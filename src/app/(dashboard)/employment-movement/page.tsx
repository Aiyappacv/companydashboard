"use client";

import * as React from "react";
import { Download, FilterX, History, Plus, UserRound, BriefcaseBusiness, Clock3, ListFilter } from "lucide-react";
import { toast } from "sonner";
import { PageHeader, Panel } from "@/components/dashboard/page-header";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { EmptyState } from "@/components/dashboard/states";
import { Pagination, SearchInput } from "@/components/dashboard/table-tools";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch, apiFetchBlob } from "@/lib/api/client";

import { useAuth } from "@/components/providers/auth-provider";
import { useDashboard } from "@/components/providers/dashboard-provider";

type MovementRow = {
  id: string;
  employeeId: string;
  employeeName: string;
  officialEmail?: string | null;
  previousManager?: string | null;
  newManager?: string | null;
  previousProject?: string | null;
  newProject?: string | null;
  movementType: "Manager Change" | "Project Change" | "Manager & Project Change";
  effectiveDate?: string | null;
  updatedBy?: string | null;
  reason?: string | null;
  updatedToRawSheet?: boolean | null;
};

type Summary = {
  totalMovements: number;
  managerChanges: number;
  projectChanges: number;
  employeesMoved: number;
  actionsPending?: number;
  updatedToRawSheetYes?: number;
  updatedToRawSheetNo?: number;
};

type EmployeeOption = { id: string; name: string; employeeCode: string; managerName?: string | null; currentProject?: string | null; officialEmail?: string | null };

const DASH = "—";

function fmtDate(v?: string | null) {
  if (!v) return DASH;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export default function EmploymentMovementPage() {
  const { user, hasPermission } = useAuth();
  const { refresh } = useDashboard();
  const isSuperuser = (user?.role || "").toUpperCase() === "SUPERUSER";
  const canWrite = hasPermission("movements.write");
  const canExport = hasPermission("exports.run") || hasPermission("movements.read");

  const [loading, setLoading] = React.useState(true);
  const [rows, setRows] = React.useState<MovementRow[]>([]);
  const [total, setTotal] = React.useState(0);
  const [summary, setSummary] = React.useState<Summary>({ totalMovements: 0, managerChanges: 0, projectChanges: 0, employeesMoved: 0 });
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(25);

  const [q, setQ] = React.useState("");
  const [prevManager, setPrevManager] = React.useState("");
  const [newManager, setNewManager] = React.useState("");
  const [prevProject, setPrevProject] = React.useState("");
  const [newProject, setNewProject] = React.useState("");
  const [movementType, setMovementType] = React.useState("all");
  const [effectiveFrom, setEffectiveFrom] = React.useState("");
  const [effectiveTo, setEffectiveTo] = React.useState("");

  const [historyOpen, setHistoryOpen] = React.useState(false);
  const [historyLoading, setHistoryLoading] = React.useState(false);
  const [historyEmployee, setHistoryEmployee] = React.useState<EmployeeOption | null>(null);
  const [historyItems, setHistoryItems] = React.useState<MovementRow[]>([]);

  const [addOpen, setAddOpen] = React.useState(false);
  const [employees, setEmployees] = React.useState<EmployeeOption[]>([]);
  const [employeeSearch, setEmployeeSearch] = React.useState("");
  const [selectedEmployeeId, setSelectedEmployeeId] = React.useState("");
  const [formNewManager, setFormNewManager] = React.useState("");
  const [formNewProject, setFormNewProject] = React.useState("");
  const [formDate, setFormDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [formReason, setFormReason] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);
  const [updatingRawId, setUpdatingRawId] = React.useState<string | null>(null);

  const selectedEmployee = React.useMemo(() => employees.find((e) => e.employeeCode === selectedEmployeeId) ?? null, [employees, selectedEmployeeId]);


  const [pendingOnly, setPendingOnly] = React.useState(false);

  const buildParams = React.useCallback((opts?: { includePendingFilter?: boolean }) => {
    const p = new URLSearchParams();
    if (q.trim()) p.set("q", q.trim());
    if (prevManager.trim()) p.set("previousManager", prevManager.trim());
    if (newManager.trim()) p.set("newManager", newManager.trim());
    if (prevProject.trim()) p.set("previousProject", prevProject.trim());
    if (newProject.trim()) p.set("newProject", newProject.trim());
    if (movementType !== "all") p.set("movementType", movementType);
    if (effectiveFrom) p.set("effectiveFrom", effectiveFrom);
    if (effectiveTo) p.set("effectiveTo", effectiveTo);
    if (opts?.includePendingFilter && pendingOnly && isSuperuser) p.set("rawSheetStatus", "pending");
    p.set("page", String(page));
    p.set("pageSize", String(pageSize));
    return p;
  }, [q, prevManager, newManager, prevProject, newProject, movementType, effectiveFrom, effectiveTo, pendingOnly, isSuperuser, page, pageSize]);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const listParams = buildParams({ includePendingFilter: true });
      const summaryParams = buildParams();
      const [listRes, summaryRes] = await Promise.all([
        apiFetch<{ data: MovementRow[]; total: number }>(`/employment-movements?${listParams.toString()}`),
        apiFetch<{ data: Summary }>(`/employment-movements/summary?${summaryParams.toString()}`),
      ]);
      setRows(listRes.data || []);
      setTotal(listRes.total || 0);
      setSummary(summaryRes.data || { totalMovements: 0, managerChanges: 0, projectChanges: 0, employeesMoved: 0 });
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : "Failed to load employment movements";
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [buildParams]);

  React.useEffect(() => {
    const t = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(t);
  }, [load]);
  React.useEffect(() => {
    if (!canWrite) return;
    let mounted = true;
    (async () => {
      try {
        const res = await apiFetch<{ data: Array<Record<string, unknown>> }>("/employees");
        if (!mounted) return;
        const list = (res.data || []).map((e) => ({
          id: String(e.id || ""),
          employeeCode: String(e.employeeCode || e.id || ""),
          name: String(e.name || ""),
          managerName: e.managerName ? String(e.managerName) : "",
          currentProject: e.currentProject ? String(e.currentProject) : "",
          officialEmail: e.officialEmail ? String(e.officialEmail) : (e.email ? String(e.email) : ""),
        }));
        setEmployees(list);
      } catch {
        // Non-blocking: manual add can still be used after refresh/permission fix.
      }
    })();
    return () => { mounted = false; };
  }, [canWrite]);

  const reloadSummary = React.useCallback(async () => {
    try {
      const params = buildParams();
      const summaryRes = await apiFetch<{ data: Summary }>(`/employment-movements/summary?${params.toString()}`);
      setSummary(summaryRes.data || { totalMovements: 0, managerChanges: 0, projectChanges: 0, employeesMoved: 0 });
    } catch {
      // Non-blocking: local row state was already updated after a successful save.
    }
  }, [buildParams]);

  const updateRawSheetStatus = async (row: MovementRow, nextValue: boolean) => {
    if (!isSuperuser) return;
    if (row.updatedToRawSheet === nextValue) return;
    setUpdatingRawId(row.id);
    try {
      const res = await apiFetch<{ data: MovementRow; changed?: boolean }>(`/employment-movements/${row.id}/raw-sheet-status`, {
        method: "PATCH",
        body: JSON.stringify({ updatedToRawSheet: nextValue }),
      });
      const updated = res.data;
      setHistoryItems((prev) => prev.map((r) => (r.id === row.id ? { ...r, updatedToRawSheet: updated.updatedToRawSheet ?? nextValue } : r)));
      if (pendingOnly) {
        const wasLastOnPage = rows.length <= 1;
        // Remove immediately from the pending-only view.
        setRows((prev) => prev.filter((r) => r.id !== row.id));
        setTotal((t) => Math.max(0, t - 1));

        if (wasLastOnPage && page > 1) {
          // Triggers load() via effect; load() refreshes list + summary.
          setPage((p) => Math.max(1, p - 1));
        } else {
          // Silent refetch to keep pagination/counts accurate without a loading flicker.
          try {
            const listParams = buildParams({ includePendingFilter: true });
            const summaryParams = buildParams();
            const [listRes, summaryRes] = await Promise.all([
              apiFetch<{ data: MovementRow[]; total: number }>(`/employment-movements?${listParams.toString()}`),
              apiFetch<{ data: Summary }>(`/employment-movements/summary?${summaryParams.toString()}`),
            ]);
            setRows(listRes.data || []);
            setTotal(listRes.total || 0);
            setSummary(summaryRes.data || { totalMovements: 0, managerChanges: 0, projectChanges: 0, employeesMoved: 0 });
          } catch {
            void reloadSummary();
          }
        }
      } else {
        setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, updatedToRawSheet: updated.updatedToRawSheet ?? nextValue } : r)));
        await reloadSummary();
      }
      toast.success(`Raw sheet status updated to ${nextValue ? "Yes" : "No"}.`);
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : "Failed to update raw sheet status";
      toast.error(message);
    } finally {
      setUpdatingRawId(null);
    }
  };

  const clearFilters = () => {
    setQ(""); setPrevManager(""); setNewManager(""); setPrevProject(""); setNewProject(""); setMovementType("all"); setEffectiveFrom(""); setEffectiveTo(""); setPendingOnly(false); setPage(1);
  };

  const openHistory = async (employeeCode: string) => {
    setHistoryOpen(true);
    setHistoryLoading(true);
    try {
      const res = await apiFetch<{ data: { employee: EmployeeOption; items: MovementRow[] } }>(`/employment-movements/employee/${encodeURIComponent(employeeCode)}`);
      setHistoryEmployee(res.data.employee);
      setHistoryItems(res.data.items || []);
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : "Failed to load movement history";
      toast.error(message);
      setHistoryOpen(false);
    } finally {
      setHistoryLoading(false);
    }
  };

  const onExport = async () => {
    setExporting(true);
    try {
      const params = buildParams({ includePendingFilter: true });
      params.delete("page");
      params.delete("pageSize");
      const { blob, filename } = await apiFetchBlob(`/employment-movements/export?${params.toString()}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename || "employment-movement.xlsx";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : "Export failed";
      toast.error(message);
    } finally {
      setExporting(false);
    }
  };

  const submitManual = async () => {
    if (!selectedEmployee) { toast.error("Select an employee"); return; }
    const managerChanged = formNewManager.trim() && formNewManager.trim() !== (selectedEmployee.managerName || "");
    const projectChanged = formNewProject.trim() && formNewProject.trim() !== (selectedEmployee.currentProject || "");
    if (!managerChanged && !projectChanged) { toast.error("Change manager or project before saving"); return; }
    setSaving(true);
    try {
      await apiFetch("/employment-movements", {
        method: "POST",
        body: JSON.stringify({
          employeeId: selectedEmployee.employeeCode,
          newManagerName: managerChanged ? formNewManager.trim() : undefined,
          newProjectName: projectChanged ? formNewProject.trim() : undefined,
          effectiveDate: formDate,
          reason: formReason.trim() || undefined,
        }),
      });
      toast.success("Movement recorded");
      setAddOpen(false);
      setSelectedEmployeeId(""); setEmployeeSearch(""); setFormNewManager(""); setFormNewProject(""); setFormReason("");
      await Promise.all([load(), refresh()]);
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : "Failed to record movement";
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const filteredEmployeeOptions = React.useMemo(() => {
    const s = employeeSearch.trim().toLowerCase();
    if (!s) return employees.slice(0, 50);
    return employees.filter((e) => [e.name, e.employeeCode, e.officialEmail, e.managerName, e.currentProject].some((v) => String(v || "").toLowerCase().includes(s))).slice(0, 50);
  }, [employees, employeeSearch]);

  const selectEmployee = (emp: EmployeeOption) => {
    setSelectedEmployeeId(emp.employeeCode);
    setFormNewManager(emp.managerName || "");
    setFormNewProject(emp.currentProject || "");
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Navigation"
        title="Employment Movement"
        description="Track manager and project movement history for employees. Historical records are preserved and never overwritten."
        actions={
          <div className="flex items-center gap-2">
            {canExport ? <Button variant="outline" onClick={onExport} disabled={exporting}><Download className="size-4" />{exporting ? "Exporting..." : "Export Excel"}</Button> : null}
            {canWrite ? <Button onClick={() => setAddOpen(true)}><Plus className="size-4" />Add Movement</Button> : null}
          </div>
        }
      />

      <div className={`grid gap-4 md:grid-cols-2 ${isSuperuser ? "xl:grid-cols-4" : "xl:grid-cols-3"}`}>
        <KpiCard label="Total Changes" value={String(summary.totalMovements)} icon={History} tone="primary" hint="All recorded movement events" />
        <KpiCard label="Project Changes" value={String(summary.projectChanges)} icon={BriefcaseBusiness} tone="info" hint="Includes combined changes" />
        <KpiCard label="Manager Changes" value={String(summary.managerChanges)} icon={UserRound} tone="warning" hint="Includes combined changes" />
        {isSuperuser ? (
          <KpiCard
            label="Actions Pending"
            value={String(summary.actionsPending ?? 0)}
            icon={Clock3}
            tone="danger"
            hint="Movement records not yet marked Yes/No"
            onClick={() => { setPendingOnly(true); setPage(1); }}
            action={<ListFilter className={`size-3.5 ${pendingOnly ? "text-primary" : "text-muted-foreground/70"}`} />}
            className={pendingOnly ? "ring-2 ring-primary/35 border-primary/30" : undefined}
            meta={
              <div className="flex flex-col items-end gap-0.5 text-[10.5px] leading-tight text-muted-foreground">
                <span><span className="font-medium text-emerald-600">Yes</span> — {summary.updatedToRawSheetYes ?? 0}</span>
                <span><span className="font-medium text-rose-600">No</span> — {summary.updatedToRawSheetNo ?? 0}</span>
              </div>
            }
          />
        ) : null}
      </div>

      <Panel className="p-4 sm:p-5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="font-heading text-[15px] font-semibold">Movement Register</h2>
            <p className="mt-1 text-xs text-muted-foreground">Search and filter actual movement records from the database.</p>
          </div>
          {isSuperuser && pendingOnly ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-2 rounded-full border border-amber-300/70 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900">
                <span className="inline-block size-2 rounded-full bg-amber-500" />
                Pending Raw Sheet Updates
                <span className="rounded-full bg-amber-200/80 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums">{total}</span>
              </span>
              <Button variant="outline" size="sm" onClick={() => { setPendingOnly(false); setPage(1); }}>
                <FilterX className="size-4" />
                Show All Movements
              </Button>
            </div>
          ) : null}
        </div>
        <div className="mb-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="xl:col-span-2">
            <SearchInput label="Search employee" value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search EMP ID, name, or email" />
          </div>
          <div>
            <Label className="mb-1.5 block text-xs">Movement Type</Label>
            <Select value={movementType} onValueChange={(v) => { setMovementType(v ?? "all"); setPage(1); }}>
              <SelectTrigger className="w-full"><SelectValue placeholder="All types" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All types</SelectItem>
                <SelectItem value="Manager Change">Manager Change</SelectItem>
                <SelectItem value="Project Change">Project Change</SelectItem>
                <SelectItem value="Manager & Project Change">Manager & Project Change</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-end">
            <Button variant="ghost" className="w-full" onClick={clearFilters}><FilterX className="size-4" />Clear Filters</Button>
          </div>
          <div>
            <Label className="mb-1.5 block text-xs">Previous Manager</Label>
            <Input value={prevManager} onChange={(e) => { setPrevManager(e.target.value); setPage(1); }} placeholder="Filter previous manager" />
          </div>
          <div>
            <Label className="mb-1.5 block text-xs">New Manager</Label>
            <Input value={newManager} onChange={(e) => { setNewManager(e.target.value); setPage(1); }} placeholder="Filter new manager" />
          </div>
          <div>
            <Label className="mb-1.5 block text-xs">Previous Project</Label>
            <Input value={prevProject} onChange={(e) => { setPrevProject(e.target.value); setPage(1); }} placeholder="Filter previous project" />
          </div>
          <div>
            <Label className="mb-1.5 block text-xs">New Project</Label>
            <Input value={newProject} onChange={(e) => { setNewProject(e.target.value); setPage(1); }} placeholder="Filter new project" />
          </div>
          <div>
            <Label className="mb-1.5 block text-xs">Effective From</Label>
            <Input type="date" value={effectiveFrom} onChange={(e) => { setEffectiveFrom(e.target.value); setPage(1); }} />
          </div>
          <div>
            <Label className="mb-1.5 block text-xs">Effective To</Label>
            <Input type="date" value={effectiveTo} onChange={(e) => { setEffectiveTo(e.target.value); setPage(1); }} />
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-border/70">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[72px]">S.No.</TableHead>
                <TableHead>EMP ID</TableHead>
                <TableHead>Employee Name</TableHead>
                <TableHead>Official Email ID</TableHead>
                <TableHead>Previous Manager</TableHead>
                <TableHead>New Manager</TableHead>
                <TableHead>Previous Project</TableHead>
                <TableHead>New Project</TableHead>
                <TableHead>Movement Type</TableHead>
                <TableHead>Effective Date</TableHead>
                <TableHead>Updated By</TableHead>
                <TableHead>Reason</TableHead>
                {isSuperuser ? <TableHead className="min-w-[170px]">Updated to Raw Sheet</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow><TableCell colSpan={isSuperuser ? 13 : 12} className="py-10 text-center text-muted-foreground">Loading movement records...</TableCell></TableRow>
              ) : rows.length === 0 ? (
                <TableRow><TableCell colSpan={isSuperuser ? 13 : 12} className="py-2"><EmptyState icon={History} title={pendingOnly ? "No pending raw sheet updates" : "No movement records found"} description={pendingOnly ? "All movement records in this view have been marked Yes or No." : "Movement records will appear here when an employee's manager or project changes."} /></TableCell></TableRow>
              ) : rows.map((row, idx) => {
                const rawValue = row.updatedToRawSheet === true ? "yes" : row.updatedToRawSheet === false ? "no" : "pending";
                const isUpdating = updatingRawId === row.id;
                return (
                <TableRow key={row.id}>
                  <TableCell>{(page - 1) * pageSize + idx + 1}</TableCell>
                  <TableCell className="font-medium">{row.employeeId || DASH}</TableCell>
                  <TableCell>
                    <button className="text-left font-medium text-primary underline-offset-4 hover:underline" onClick={() => openHistory(row.employeeId)}>
                      {row.employeeName || DASH}
                    </button>
                  </TableCell>
                  <TableCell>{row.officialEmail || DASH}</TableCell>
                  <TableCell>{row.previousManager || DASH}</TableCell>
                  <TableCell>{row.newManager || DASH}</TableCell>
                  <TableCell>{row.previousProject || DASH}</TableCell>
                  <TableCell>{row.newProject || DASH}</TableCell>
                  <TableCell>
                    <span className="inline-flex rounded-full border border-border bg-background px-2 py-1 text-[11px] font-medium">{row.movementType}</span>
                  </TableCell>
                  <TableCell>{fmtDate(row.effectiveDate)}</TableCell>
                  <TableCell>{row.updatedBy || DASH}</TableCell>
                  <TableCell className="max-w-[260px] truncate" title={row.reason || ""}>{row.reason || DASH}</TableCell>
                  {isSuperuser ? (
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span
                          aria-hidden
                          className={
                            "inline-block size-2.5 shrink-0 rounded-full " +
                            (rawValue === "yes" ? "bg-emerald-500" : rawValue === "no" ? "bg-rose-500" : "bg-amber-400")
                          }
                        />
                        <Select
                          value={rawValue}
                          onValueChange={(v) => {
                            if (v === "yes") void updateRawSheetStatus(row, true);
                            if (v === "no") void updateRawSheetStatus(row, false);
                          }}
                          disabled={isUpdating}
                        >
                          <SelectTrigger size="sm" className="h-8 w-[124px]">
                            <SelectValue placeholder="Pending" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="pending" disabled>
                              Pending
                            </SelectItem>
                            <SelectItem value="yes">Yes</SelectItem>
                            <SelectItem value="no">No</SelectItem>
                          </SelectContent>
                        </Select>
                        {isUpdating ? <span className="text-[11px] text-muted-foreground">Saving...</span> : null}
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        <div className="mt-4">
          <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={(s) => { setPageSize(s); setPage(1); }} />
        </div>
      </Panel>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Add Movement</DialogTitle>
            <DialogDescription>Record a real manager/project movement. This updates the employee assignment and stores an immutable history record.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2">
              <Label>Employee (search by EMP ID / name)</Label>
              <Input className="mt-1.5" value={employeeSearch} onChange={(e) => setEmployeeSearch(e.target.value)} placeholder="Type to search employee..." />
              <div className="mt-2 max-h-40 overflow-auto rounded-md border">
                {filteredEmployeeOptions.length === 0 ? <div className="p-3 text-sm text-muted-foreground">No employees found.</div> : filteredEmployeeOptions.map((emp) => (
                  <button key={emp.employeeCode} type="button" className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-muted ${selectedEmployeeId === emp.employeeCode ? "bg-muted" : ""}`} onClick={() => selectEmployee(emp)}>
                    <span><span className="font-medium">{emp.name}</span> <span className="text-muted-foreground">({emp.employeeCode})</span></span>
                    <span className="text-xs text-muted-foreground">{emp.currentProject || "No project"}</span>
                  </button>
                ))}
              </div>
            </div>
            <div>
              <Label>Current Manager</Label>
              <Input className="mt-1.5" value={selectedEmployee?.managerName || ""} readOnly placeholder="Select an employee" />
            </div>
            <div>
              <Label>Current Project</Label>
              <Input className="mt-1.5" value={selectedEmployee?.currentProject || ""} readOnly placeholder="Select an employee" />
            </div>
            <div>
              <Label>New Manager</Label>
              <Input className="mt-1.5" value={formNewManager} onChange={(e) => setFormNewManager(e.target.value)} placeholder="Enter new manager name" />
            </div>
            <div>
              <Label>New Project</Label>
              <Input className="mt-1.5" value={formNewProject} onChange={(e) => setFormNewProject(e.target.value)} placeholder="Enter new project name" />
            </div>
            <div>
              <Label>Effective Date</Label>
              <Input className="mt-1.5" type="date" value={formDate} onChange={(e) => setFormDate(e.target.value)} />
            </div>
            <div className="md:col-span-2">
              <Label>Reason / Comment</Label>
              <Textarea className="mt-1.5" value={formReason} onChange={(e) => setFormReason(e.target.value)} placeholder="Optional reason for the movement" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button onClick={submitManual} disabled={saving || !selectedEmployee}>{saving ? "Saving..." : "Save Movement"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Employee Movement History</DialogTitle>
            <DialogDescription>
              {historyEmployee ? `${historyEmployee.name} (${historyEmployee.employeeCode})` : "Movement timeline"}
            </DialogDescription>
          </DialogHeader>
          {historyLoading ? (
            <div className="py-8 text-center text-sm text-muted-foreground">Loading history...</div>
          ) : historyItems.length === 0 ? (
            <EmptyState icon={History} title="No movement history" description="This employee has no recorded manager/project movement events yet." />
          ) : (
            <div className="max-h-[60vh] space-y-3 overflow-auto pr-1">
              {historyItems.map((item) => (
                <div key={item.id} className="rounded-xl border border-border/70 bg-background p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex rounded-full border border-border px-2 py-1 text-[11px] font-medium">{item.movementType}</span>
                    <span className="text-xs text-muted-foreground">{fmtDate(item.effectiveDate)}</span>
                  </div>
                  <div className="mt-3 grid gap-2 text-sm md:grid-cols-2">
                    <div><span className="text-muted-foreground">Previous Manager:</span> <span className="font-medium">{item.previousManager || DASH}</span></div>
                    <div><span className="text-muted-foreground">New Manager:</span> <span className="font-medium">{item.newManager || DASH}</span></div>
                    <div><span className="text-muted-foreground">Previous Project:</span> <span className="font-medium">{item.previousProject || DASH}</span></div>
                    <div><span className="text-muted-foreground">New Project:</span> <span className="font-medium">{item.newProject || DASH}</span></div>
                    <div><span className="text-muted-foreground">Updated By:</span> <span className="font-medium">{item.updatedBy || DASH}</span></div>
                    <div><span className="text-muted-foreground">Reason:</span> <span className="font-medium">{item.reason || DASH}</span></div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
