"use client";

import * as React from "react";
import {
  CalendarClock,
  Download,
  Eye,
  FileSpreadsheet,
  FileUp,
  Filter,
  History,
  RefreshCw,
  SearchX,
  Trash2,
  UserMinus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { apiFetch, apiFetchBlob } from "@/lib/api/client";
import { useAuth } from "@/components/providers/auth-provider";
import { PageHeader, Panel } from "@/components/dashboard/page-header";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { EmptyState } from "@/components/dashboard/states";
import { AvatarChip } from "@/components/dashboard/avatar";
import { Pagination, SearchInput, SortHeader, useTableState } from "@/components/dashboard/table-tools";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { Textarea } from "@/components/ui/textarea";
import { formatDate } from "@/lib/utils/date";
import { formatNumber } from "@/lib/utils/format";
import { cn } from "@/lib/utils";

type SortKey =
  | "empId" | "name" | "manager" | "currentProject" | "role" | "designation"
  | "officialEmail" | "workMode" | "workLocation" | "startDate" | "endDate" | "sapStatus" | "opsComments";

type ExitedEmployee = {
  id: string;
  empId: string;
  sourceEmpId: string | null;
  sourceSno: string | null;
  name: string | null;
  manager: string | null;
  currentProject: string | null;
  role: string | null;
  officialEmail: string | null;
  designation: string | null;
  workMode: string | null;
  workLocation: string | null;
  startDate: string | null;
  endDate: string | null;
  noticeStatus: string | null;
  latestLwd1: string | null;
  latestLwd2: string | null;
  latestLwd3: string | null;
  sapStatus: string | null;
  project1: string | null;
  project2: string | null;
  project3: string | null;
  project4: string | null;
  project5: string | null;
  language: string | null;
  opsSheet: string | null;
  comments: string | null;
  opsComments: string | null;
  sourceWorkbook: string | null;
  sourceSheet: string | null;
  sourceRowNumber: number | null;
  importBatchId: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

type ListResponse = {
  data: {
    rows: ExitedEmployee[];
    total: number;
    page: number;
    pageSize: number;
    facets: {
      managers: string[];
      projects: string[];
      roles: string[];
      designations: string[];
      workLocations: string[];
    };
  };
};

type Summary = {
  total: number;
  exitsThisMonth: number;
  exitsThisQuarter: number;
  byProject: { project: string; count: number }[];
  asOf: string;
  latestImportAt: string | null;
};

type SheetOption = { name: string; recordCount: number; isDefault: boolean };
type PreviewRow = {
  rowNumber: number;
  status: "valid" | "invalid";
  action: "new" | "update" | null;
  errors: string[];
  values: Record<string, unknown>;
};

type PreviewData = {
  fileName: string;
  sheetName: string;
  defaultSheet: string;
  sheets: SheetOption[];
  summary: { totalRows: number; validRows: number; invalidRows: number; duplicateEmpIds: number; newRecords: number; existingRecords: number };
  duplicateEmpIds: string[];
  rows: PreviewRow[];
};

type ImportBatch = {
  id: string;
  batchId: string;
  fileName: string | null;
  sheetName: string | null;
  status: string;
  totalRows: number;
  validRows: number;
  invalidRows: number;
  newEmployees: number;
  updatedEmployees: number;
  failedRows: number;
  importedBy: string | null;
  importedAt: string | null;
  details?: { rows?: PreviewRow[]; duplicateEmpIds?: string[] };
};

const COLUMNS: { key: keyof ExitedEmployee | "actions"; label: string; sortKey?: SortKey; defaultVisible?: boolean }[] = [
  { key: "empId", label: "EMP ID", sortKey: "empId", defaultVisible: true },
  { key: "name", label: "Name", sortKey: "name", defaultVisible: true },
  { key: "manager", label: "Manager", sortKey: "manager", defaultVisible: true },
  { key: "currentProject", label: "Current Project", sortKey: "currentProject", defaultVisible: true },
  { key: "role", label: "Role", sortKey: "role", defaultVisible: true },
  { key: "designation", label: "Designation", sortKey: "designation", defaultVisible: true },
  { key: "officialEmail", label: "Official Email ID", sortKey: "officialEmail", defaultVisible: true },
  { key: "workMode", label: "Work Mode", sortKey: "workMode", defaultVisible: true },
  { key: "workLocation", label: "Work Location", sortKey: "workLocation", defaultVisible: true },
  { key: "startDate", label: "Start Date", sortKey: "startDate", defaultVisible: true },
  { key: "endDate", label: "End Date", sortKey: "endDate", defaultVisible: true },
  { key: "latestLwd1", label: "Latest LWD", sortKey: "endDate", defaultVisible: true },
  { key: "sapStatus", label: "SAP Status", sortKey: "sapStatus", defaultVisible: true },
  { key: "opsComments", label: "Ops Comments", sortKey: "opsComments", defaultVisible: true },
  { key: "actions", label: "Actions", defaultVisible: true },
];

function display(value: unknown): string {
  if (value === null || value === undefined) return "—";
  const text = String(value).trim();
  return text || "—";
}

function displayDate(value: string | null | undefined): string {
  if (!value) return "—";
  try { return formatDate(value); } catch { return value; }
}

function latestLwd(row: ExitedEmployee): string | null {
  return row.latestLwd3 || row.latestLwd2 || row.latestLwd1 || null;
}

export default function ExitedEmployeesPage() {
  const { user, hasPermission } = useAuth();
  const canImport = hasPermission("imports.write") && hasPermission("employees.write");
  const canExport = hasPermission("employees.export") || hasPermission("employees.read");
  const canEdit = hasPermission("employees.write");
  const isSuperuser = (user?.role || "").toUpperCase() === "SUPERUSER";

  const table = useTableState<SortKey>("endDate");
  const [search, setSearch] = React.useState("");
  const [manager, setManager] = React.useState("all");
  const [project, setProject] = React.useState("all");
  const [role, setRole] = React.useState("all");
  const [designation, setDesignation] = React.useState("all");
  const [workLocation, setWorkLocation] = React.useState("all");
  const [exitDateFrom, setExitDateFrom] = React.useState("");
  const [exitDateTo, setExitDateTo] = React.useState("");

  const [rows, setRows] = React.useState<ExitedEmployee[]>([]);
  const [total, setTotal] = React.useState(0);
  const [facets, setFacets] = React.useState<ListResponse["data"]["facets"]>({ managers: [], projects: [], roles: [], designations: [], workLocations: [] });
  const [summary, setSummary] = React.useState<Summary | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [exporting, setExporting] = React.useState(false);

  const [visible, setVisible] = React.useState<Record<string, boolean>>(
    Object.fromEntries(COLUMNS.map((c) => [String(c.key), c.defaultVisible !== false])),
  );

  // Detail / edit
  const [selected, setSelected] = React.useState<ExitedEmployee | null>(null);
  const [detailOpen, setDetailOpen] = React.useState(false);
  const [editOpsComments, setEditOpsComments] = React.useState("");
  const [editComments, setEditComments] = React.useState("");
  const [editSapStatus, setEditSapStatus] = React.useState("");
  const [savingDetail, setSavingDetail] = React.useState(false);

  // Import
  const [importOpen, setImportOpen] = React.useState(false);
  const [importFile, setImportFile] = React.useState<File | null>(null);
  const [importSheet, setImportSheet] = React.useState("");
  const [preview, setPreview] = React.useState<PreviewData | null>(null);
  const [previewing, setPreviewing] = React.useState(false);
  const [committing, setCommitting] = React.useState(false);
  const [dragOver, setDragOver] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  // Import history
  const [history, setHistory] = React.useState<ImportBatch[]>([]);
  const [historyOpen, setHistoryOpen] = React.useState(false);
  const [historyDetail, setHistoryDetail] = React.useState<ImportBatch | null>(null);

  // Permanent delete (SUPERUSER only)
  const [selectedEmpIds, setSelectedEmpIds] = React.useState<Set<string>>(new Set());
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [deleteMode, setDeleteMode] = React.useState<"ids" | "filtered">("ids");
  const [deleteConfirmText, setDeleteConfirmText] = React.useState("");
  const [deleting, setDeleting] = React.useState(false);
  const [deleteAllOpen, setDeleteAllOpen] = React.useState(false);
  const [deleteAllConfirmText, setDeleteAllConfirmText] = React.useState("");
  const [deleteAllExpectedCount, setDeleteAllExpectedCount] = React.useState<number>(0);
  const [deletingAll, setDeletingAll] = React.useState(false);

  const clearSelection = React.useCallback(() => setSelectedEmpIds(new Set()), []);
  const resetPageAndClearSelection = React.useCallback(() => {
    table.resetPage();
    setSelectedEmpIds(new Set());
  }, [table]);

  const buildParams = React.useCallback(() => {
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (manager !== "all") params.set("manager", manager);
    if (project !== "all") params.set("project", project);
    if (role !== "all") params.set("role", role);
    if (designation !== "all") params.set("designation", designation);
    if (workLocation !== "all") params.set("workLocation", workLocation);
    if (exitDateFrom) params.set("exitDateFrom", exitDateFrom);
    if (exitDateTo) params.set("exitDateTo", exitDateTo);
    params.set("sortBy", table.sort.column);
    params.set("sortDirection", table.sort.direction);
    params.set("page", String(table.page));
    params.set("pageSize", String(table.pageSize));
    return params;
  }, [search, manager, project, role, designation, workLocation, exitDateFrom, exitDateTo, table.sort.column, table.sort.direction, table.page, table.pageSize]);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const params = buildParams();
      const [listRes, summaryRes] = await Promise.all([
        apiFetch<ListResponse>(`/exited-employees?${params.toString()}`),
        apiFetch<{ data: Summary }>("/exited-employees/summary"),
      ]);
      setRows(listRes.data.rows);
      setTotal(listRes.data.total);
      setFacets(listRes.data.facets);
      setSummary(summaryRes.data);
    } catch (err) {
      toast.error("Failed to load exited employees", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setLoading(false);
    }
  }, [buildParams]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- initial/filtered load triggers async fetch
  React.useEffect(() => { void load(); }, [load]);

  const loadHistory = React.useCallback(async () => {
    try {
      const res = await apiFetch<{ data: { rows: ImportBatch[] } }>("/exited-employees/import/history?page=1&pageSize=20");
      setHistory(res.data.rows || []);
    } catch {
      setHistory([]);
    }
  }, []);

  function resetFilters() {
    setSearch(""); setManager("all"); setProject("all"); setRole("all");
    setDesignation("all"); setWorkLocation("all"); setExitDateFrom(""); setExitDateTo("");
    table.resetPage();
  }

  const hasFilters = !!(search.trim() || manager !== "all" || project !== "all" || role !== "all" || designation !== "all" || workLocation !== "all" || exitDateFrom || exitDateTo);
  const pageCount = Math.max(1, Math.ceil(total / table.pageSize));
  const safePage = Math.min(table.page, pageCount);

  const selectedOnPageCount = rows.filter((r) => selectedEmpIds.has(r.empId)).length;
  const allOnPageSelected = rows.length > 0 && selectedOnPageCount === rows.length;
  const someOnPageSelected = selectedOnPageCount > 0 && !allOnPageSelected;
  const selectedCount = selectedEmpIds.size;
  const isAdminRole = isSuperuser || (user?.role || "").toUpperCase() === "ADMIN";
  // Existing selected-delete UI was Superuser-gated; keep it. Delete-all endpoint allows Admin+permission too.
  const canDelete = isSuperuser && hasPermission("exited_employees.delete") && hasPermission("employees.delete");
  const canDeleteAll = isAdminRole && hasPermission("exited_employees.delete");

  function toggleRowSelection(empId: string, checked: boolean) {
    setSelectedEmpIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(empId);
      else next.delete(empId);
      return next;
    });
  }

  function toggleSelectAllOnPage(checked: boolean) {
    setSelectedEmpIds((prev) => {
      const next = new Set(prev);
      for (const row of rows) {
        if (checked) next.add(row.empId);
        else next.delete(row.empId);
      }
      return next;
    });
  }

  function openDeleteDialog(mode: "ids" | "filtered") {
    if (!canDelete) return;
    if (mode === "ids" && selectedEmpIds.size === 0) {
      toast.error("Select at least one exited employee record to delete.");
      return;
    }
    if (mode === "filtered" && total <= 0) {
      toast.error("No records match the current filters.");
      return;
    }
    setDeleteMode(mode);
    setDeleteConfirmText("");
    setDeleteOpen(true);
  }

  async function confirmPermanentDelete() {
    if (!canDelete) return;
    if (deleteConfirmText.trim() !== "DELETE") {
      toast.error("Type DELETE to confirm permanent deletion.");
      return;
    }
    const expectedCount = deleteMode === "filtered" ? total : selectedEmpIds.size;
    if (expectedCount <= 0) {
      toast.error("No records selected for deletion.");
      return;
    }
    setDeleting(true);
    try {
      const payload = deleteMode === "filtered"
        ? {
            mode: "filtered" as const,
            confirmation: "DELETE",
            expectedCount,
            search: search.trim() || undefined,
            manager: manager !== "all" ? manager : undefined,
            project: project !== "all" ? project : undefined,
            role: role !== "all" ? role : undefined,
            designation: designation !== "all" ? designation : undefined,
            workLocation: workLocation !== "all" ? workLocation : undefined,
            exitDateFrom: exitDateFrom || undefined,
            exitDateTo: exitDateTo || undefined,
          }
        : {
            mode: "ids" as const,
            confirmation: "DELETE",
            empIds: Array.from(selectedEmpIds),
          };
      const res = await apiFetch<{ data: { deletedCount: number; deletedEmpIds: string[] } }>("/exited-employees", {
        method: "DELETE",
        body: JSON.stringify(payload),
      });
      const count = res.data?.deletedCount ?? 0;
      toast.success("Exited employee records permanently deleted", {
        description: `${count} record${count === 1 ? "" : "s"} removed from the database.`,
      });
      setDeleteOpen(false);
      setDeleteConfirmText("");
      setSelectedEmpIds(new Set());
      // Refresh data; reset to first page for filtered deletions to avoid empty pages.
      if (deleteMode === "filtered") {
        table.setPage(1);
      }
      await Promise.all([load(), loadHistory()]);
    } catch (err) {
      toast.error("Permanent deletion failed", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setDeleting(false);
    }
  }

  function openDeleteAllDialog() {
    if (!canDeleteAll) return;
    setDeleteAllExpectedCount(summary?.total ?? total ?? 0);
    setDeleteAllConfirmText("");
    setDeleteAllOpen(true);
  }

  async function confirmPermanentDeleteAll() {
    if (!canDeleteAll) return;
    if (deleteAllConfirmText.trim() !== "DELETE ALL EXITED DATA") {
      toast.error("Type DELETE ALL EXITED DATA to confirm permanent deletion.");
      return;
    }
    setDeletingAll(true);
    try {
      const res = await apiFetch<{ data: { deletedCount: number } }>("/exited-employees/permanent-delete-all", {
        method: "POST",
        body: JSON.stringify({
          confirmation: "DELETE ALL EXITED DATA",
          expectedCount: deleteAllExpectedCount,
        }),
      });
      const count = res.data?.deletedCount ?? 0;
      toast.success("All exited employee data has been permanently deleted.", {
        description: `${count} record${count === 1 ? "" : "s"} removed from the database.`,
      });
      setDeleteAllOpen(false);
      setDeleteAllConfirmText("");
      setSelectedEmpIds(new Set());
      table.setPage(1);
      await Promise.all([load(), loadHistory()]);
    } catch (err) {
      toast.error("Permanent deletion failed", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setDeletingAll(false);
    }
  }

  async function openDetail(row: ExitedEmployee) {
    try {
      const res = await apiFetch<{ data: ExitedEmployee }>(`/exited-employees/${encodeURIComponent(row.empId)}`);
      const detail = res.data;
      setSelected(detail);
      setEditOpsComments(detail.opsComments ?? "");
      setEditComments(detail.comments ?? "");
      setEditSapStatus(detail.sapStatus ?? "");
      setDetailOpen(true);
    } catch (err) {
      toast.error("Could not load employee details", { description: err instanceof Error ? err.message : String(err) });
    }
  }

  async function saveDetail() {
    if (!selected) return;
    setSavingDetail(true);
    try {
      const res = await apiFetch<{ data: ExitedEmployee }>(`/exited-employees/${encodeURIComponent(selected.empId)}`, {
        method: "PATCH",
        body: JSON.stringify({ opsComments: editOpsComments, comments: editComments, sapStatus: editSapStatus }),
      });
      setSelected(res.data);
      setRows((current) => current.map((r) => (r.empId === res.data.empId ? res.data : r)));
      toast.success("Employee record updated");
    } catch (err) {
      toast.error("Update failed", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setSavingDetail(false);
    }
  }

  function resetImport() {
    setImportFile(null);
    setImportSheet("");
    setPreview(null);
    setPreviewing(false);
    setCommitting(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function runPreview(file?: File | null, sheet?: string) {
    const chosen = file ?? importFile;
    if (!chosen) return;
    setPreviewing(true);
    try {
      const fd = new FormData();
      fd.append("file", chosen);
      const sheetToUse = sheet ?? importSheet;
      if (sheetToUse) fd.append("sheetName", sheetToUse);
      const res = await apiFetch<{ data: PreviewData }>("/exited-employees/import/preview", { method: "POST", body: fd });
      setPreview(res.data);
      setImportSheet(res.data.sheetName);
      toast.success("Preview ready", { description: `${res.data.summary.validRows} valid of ${res.data.summary.totalRows} rows detected.` });
    } catch (err) {
      toast.error("Preview failed", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setPreviewing(false);
    }
  }

  async function handleFile(file: File | null) {
    setImportFile(file);
    setPreview(null);
    setImportSheet("");
    if (file) await runPreview(file, "");
  }

  async function commitImport() {
    if (!importFile || !preview) return;
    if (preview.summary.validRows <= 0) {
      toast.error("No valid rows to import");
      return;
    }
    setCommitting(true);
    try {
      const fd = new FormData();
      fd.append("file", importFile);
      fd.append("sheetName", preview.sheetName);
      const res = await apiFetch<{ data: { inserted: number; updated: number; skipped: number; totalRows: number } }>(
        "/exited-employees/import/commit",
        { method: "POST", body: fd },
      );
      toast.success("Exited employees imported", {
        description: `${res.data.inserted} new, ${res.data.updated} updated, ${res.data.skipped} invalid rows excluded.`,
      });
      setImportOpen(false);
      resetImport();
      await Promise.all([load(), loadHistory()]);
    } catch (err) {
      toast.error("Import failed", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setCommitting(false);
    }
  }

  async function exportExcel() {
    setExporting(true);
    try {
      const params = buildParams();
      params.delete("page");
      params.delete("pageSize");
      params.delete("sortBy");
      params.delete("sortDirection");
      const { blob, filename } = await apiFetchBlob(`/exited-employees/export?${params.toString()}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename || "exited-employees.xlsx";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("Export ready", { description: "The filtered exited employee list was downloaded." });
    } catch (err) {
      toast.error("Export failed", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setExporting(false);
    }
  }

  const visibleCols = COLUMNS.filter((c) => visible[String(c.key)] !== false);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="People & capacity"
        title="Exited Employees"
        description="A dedicated, auditable record of employees who have exited the organization. Imports are validated before commit and never modify the active Workforce Dump."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => { void load(); void loadHistory(); }}>
              <RefreshCw className="size-3.5" /> Refresh
            </Button>
            <Button variant="outline" size="sm" onClick={() => { setHistoryOpen(true); void loadHistory(); }}>
              <History className="size-3.5" /> Import history
            </Button>
            {canExport ? (
              <Button variant="outline" size="sm" onClick={() => void exportExcel()} disabled={exporting}>
                <Download className="size-3.5" /> {exporting ? "Exporting…" : "Export Excel"}
              </Button>
            ) : null}
            {canImport ? (
              <Button size="sm" onClick={() => { resetImport(); setImportOpen(true); }}>
                <FileUp className="size-3.5" /> Import Excel
              </Button>
            ) : null}
            {canDelete ? (
              <Button
                variant="destructive"
                size="sm"
                onClick={() => openDeleteDialog("ids")}
                disabled={selectedCount === 0 || deleting || deletingAll}
                title={selectedCount === 0 ? "Select records to delete" : "Permanently delete selected records"}
              >
                <Trash2 className="size-3.5" /> Delete Data
              </Button>
            ) : null}
            {canDeleteAll ? (
              <Button
                variant="destructive"
                size="sm"
                onClick={openDeleteAllDialog}
                disabled={deleting || deletingAll}
                title="Permanently delete all exited employee records"
                className="bg-red-700 text-white hover:bg-red-800"
              >
                <Trash2 className="size-3.5" /> Permanently Delete Exited Data
              </Button>
            ) : null}
          </div>
        }
      />

      <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4" aria-label="Exited employee indicators">
        <KpiCard label="Total Exited Employees" value={formatNumber(summary?.total ?? 0)} hint="All exited records in database" icon={UserMinus} tone="primary" />
        <KpiCard label="Exits This Month" value={formatNumber(summary?.exitsThisMonth ?? 0)} hint={summary?.asOf ? `As of ${displayDate(summary.asOf)}` : "Current month"} icon={CalendarClock} tone="warning" />
        <KpiCard label="Exits This Quarter" value={formatNumber(summary?.exitsThisQuarter ?? 0)} hint="Current calendar quarter" icon={Users} tone="info" />
        <KpiCard
          label="Exits by Project"
          value={formatNumber(summary?.byProject?.[0]?.count ?? 0)}
          hint={summary?.byProject?.[0]?.project ? `Top: ${summary.byProject[0].project}` : "No project data yet"}
          icon={FileSpreadsheet}
          tone="neutral"
          meta={summary?.byProject?.length ? <span className="text-[9.5px] text-muted-foreground">{summary.byProject.length} projects</span> : undefined}
        />
      </section>

      {summary?.byProject?.length ? (
        <Panel className="px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold text-muted-foreground">Exits by project</span>
            {summary.byProject.slice(0, 8).map((item) => (
              <button
                key={item.project}
                type="button"
                onClick={() => { setProject(item.project); resetPageAndClearSelection(); }}
                className="rounded-full border border-border/70 bg-card px-2.5 py-1 text-[10.5px] text-muted-foreground hover:text-foreground"
              >
                {item.project} <span className="font-semibold text-foreground">{item.count}</span>
              </button>
            ))}
          </div>
        </Panel>
      ) : null}

      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border/60 px-3.5 py-3 sm:px-4">
          <div>
            <div className="text-sm font-semibold">Exited employee records</div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
              <span>{formatNumber(total)} record{total === 1 ? "" : "s"}{hasFilters ? " (filtered)" : ""}</span>
              {canDelete && selectedCount > 0 ? (
                <span className="inline-flex items-center rounded-full border border-danger/20 bg-danger/5 px-2 py-0.5 font-medium text-danger">
                  {formatNumber(selectedCount)} selected
                </span>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <SearchInput value={search} onChange={(v) => { setSearch(v); resetPageAndClearSelection(); }} placeholder="Search EMP ID, name, email…" label="Search exited employees" />
            <Select value={manager} onValueChange={(v) => { setManager(v ?? "all"); resetPageAndClearSelection(); }}>
              <SelectTrigger size="sm" className="bg-card/60 w-[150px]"><SelectValue placeholder="Manager" /></SelectTrigger>
              <SelectContent align="end"><SelectItem value="all">All managers</SelectItem>{facets.managers.map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={project} onValueChange={(v) => { setProject(v ?? "all"); resetPageAndClearSelection(); }}>
              <SelectTrigger size="sm" className="bg-card/60 w-[150px]"><SelectValue placeholder="Project" /></SelectTrigger>
              <SelectContent align="end"><SelectItem value="all">All projects</SelectItem>{facets.projects.map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={role} onValueChange={(v) => { setRole(v ?? "all"); resetPageAndClearSelection(); }}>
              <SelectTrigger size="sm" className="bg-card/60 w-[130px]"><SelectValue placeholder="Role" /></SelectTrigger>
              <SelectContent align="end"><SelectItem value="all">All roles</SelectItem>{facets.roles.map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={designation} onValueChange={(v) => { setDesignation(v ?? "all"); resetPageAndClearSelection(); }}>
              <SelectTrigger size="sm" className="bg-card/60 w-[140px]"><SelectValue placeholder="Designation" /></SelectTrigger>
              <SelectContent align="end"><SelectItem value="all">All designations</SelectItem>{facets.designations.map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={workLocation} onValueChange={(v) => { setWorkLocation(v ?? "all"); resetPageAndClearSelection(); }}>
              <SelectTrigger size="sm" className="bg-card/60 w-[140px]"><SelectValue placeholder="Location" /></SelectTrigger>
              <SelectContent align="end"><SelectItem value="all">All locations</SelectItem>{facets.workLocations.map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent>
            </Select>
            <Input type="date" value={exitDateFrom} onChange={(e) => { setExitDateFrom(e.target.value); resetPageAndClearSelection(); }} className="h-8 w-[135px] bg-card/60 text-xs" aria-label="Exit date from" />
            <Input type="date" value={exitDateTo} onChange={(e) => { setExitDateTo(e.target.value); resetPageAndClearSelection(); }} className="h-8 w-[135px] bg-card/60 text-xs" aria-label="Exit date to" />
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="bg-card/60" />}>Columns</DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuLabel>Visible columns</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {COLUMNS.filter((c) => c.key !== "actions").map((c) => (
                  <DropdownMenuCheckboxItem key={String(c.key)} checked={visible[String(c.key)] !== false} onCheckedChange={(checked) => setVisible((v) => ({ ...v, [String(c.key)]: checked === true }))}>
                    {c.label}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button variant="ghost" size="sm" onClick={() => { resetFilters(); clearSelection(); }} disabled={!hasFilters} className="text-muted-foreground">
              <Filter className="size-3.5" /> Clear
            </Button>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-muted-foreground">Loading exited employees…</div>
        ) : rows.length === 0 ? (
          <div className="p-6">
            <EmptyState icon={SearchX} title={hasFilters ? "No exited employees match this view" : "No exited employees imported yet"} description={hasFilters ? "Try clearing a filter or broadening the date range." : "Import the exited employee workbook to populate this module. Active Workforce Dump records are not affected."} />
          </div>
        ) : (
          <>
            {canDelete ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/20 px-3.5 py-2.5 sm:px-4">
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                  <label className="inline-flex items-center gap-2 rounded-md px-1 py-1 text-foreground">
                    <input
                      type="checkbox"
                      className="size-4 rounded border-border accent-[var(--primary)]"
                      checked={allOnPageSelected}
                      ref={(el) => { if (el) el.indeterminate = someOnPageSelected; }}
                      onChange={(e) => toggleSelectAllOnPage(e.target.checked)}
                      aria-label="Select all records on this page"
                    />
                    <span className="font-medium">Select page</span>
                  </label>
                  <span>{formatNumber(selectedOnPageCount)} on this page selected</span>
                  {hasFilters ? <span className="text-muted-foreground/80">Filtered total: {formatNumber(total)}</span> : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {selectedCount > 0 ? (
                    <Button variant="ghost" size="sm" onClick={() => setSelectedEmpIds(new Set())} disabled={deleting}>
                      Clear selection
                    </Button>
                  ) : null}
                  {hasFilters && total > rows.length ? (
                    <Button variant="outline" size="sm" onClick={() => openDeleteDialog("filtered")} disabled={deleting || total === 0}>
                      Select all filtered ({formatNumber(total)})
                    </Button>
                  ) : null}
                  <Button variant="destructive" size="sm" onClick={() => openDeleteDialog("ids")} disabled={selectedCount === 0 || deleting}>
                    <Trash2 className="size-3.5" /> Delete selected ({formatNumber(selectedCount)})
                  </Button>
                </div>
              </div>
            ) : null}
            <Table className="min-w-[1700px] text-xs">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  {canDelete ? (
                    <TableHead className="w-10">
                      <input
                        type="checkbox"
                        className="size-4 rounded border-border accent-[var(--primary)]"
                        checked={allOnPageSelected}
                        ref={(el) => { if (el) el.indeterminate = someOnPageSelected; }}
                        onChange={(e) => toggleSelectAllOnPage(e.target.checked)}
                        aria-label="Select all records on this page"
                      />
                    </TableHead>
                  ) : null}
                  {visibleCols.map((col) => col.sortKey ? (
                    <SortHeader key={String(col.key)} column={col.sortKey} label={col.label} active={table.sort.column === col.sortKey} direction={table.sort.direction} onSort={(col) => { table.onSort(col as SortKey); clearSelection(); }} />
                  ) : (
                    <TableHead key={String(col.key)}>{col.label}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => {
                  const checked = selectedEmpIds.has(row.empId);
                  return (
                  <TableRow key={row.id} className={cn("group cursor-pointer", checked && "bg-danger/[0.03]")} onClick={() => void openDetail(row)}>
                    {canDelete ? (
                      <TableCell className="w-10" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          className="size-4 rounded border-border accent-[var(--primary)]"
                          checked={checked}
                          onChange={(e) => toggleRowSelection(row.empId, e.target.checked)}
                          aria-label={`Select exited employee ${row.empId}`}
                        />
                      </TableCell>
                    ) : null}
                    {visibleCols.map((col) => {
                      if (col.key === "actions") {
                        return (
                          <TableCell key="actions">
                            <Button variant="ghost" size="xs" onClick={(e) => { e.stopPropagation(); void openDetail(row); }}>
                              <Eye className="size-3.5" /> View
                            </Button>
                          </TableCell>
                        );
                      }
                      if (col.key === "empId") {
                        return <TableCell key={col.key} className="font-medium text-foreground">{display(row.empId)}</TableCell>;
                      }
                      if (col.key === "name") {
                        return (
                          <TableCell key={col.key}>
                            <div className="flex items-center gap-2">
                              <AvatarChip name={row.name || row.empId} size="sm" />
                              <div className="min-w-0">
                                <div className="truncate font-medium text-foreground">{display(row.name)}</div>
                                <div className="truncate text-[10px] text-muted-foreground">{display(row.officialEmail)}</div>
                              </div>
                            </div>
                          </TableCell>
                        );
                      }
                      if (col.key === "startDate" || col.key === "endDate") {
                        return <TableCell key={col.key} className="tabular-nums text-muted-foreground">{displayDate(row[col.key])}</TableCell>;
                      }
                      if (col.key === "latestLwd1") {
                        return <TableCell key={col.key} className="tabular-nums text-muted-foreground">{displayDate(latestLwd(row))}</TableCell>;
                      }
                      if (col.key === "sapStatus") {
                        const v = row.sapStatus;
                        return <TableCell key={col.key}>{v ? <Badge variant="outline" className="text-[10px]">{v}</Badge> : <span className="text-muted-foreground">—</span>}</TableCell>;
                      }
                      const value = row[col.key as keyof ExitedEmployee];
                      return <TableCell key={String(col.key)} className="max-w-[220px] truncate text-muted-foreground" title={typeof value === "string" ? value : undefined}>{display(value)}</TableCell>;
                    })}
                  </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <div className="border-t border-border/60">
              <Pagination page={safePage} pageSize={table.pageSize} total={total} onPageChange={(p) => { table.setPage(p); clearSelection(); }} onPageSizeChange={(s) => { table.setPageSize(s); clearSelection(); }} pageSizeOptions={[10, 25, 50, 100]} />
            </div>
          </>
        )}
      </Panel>

      {/* Detail sheet */}
      <Sheet open={detailOpen} onOpenChange={setDetailOpen}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          <SheetHeader>
            <SheetTitle>{selected?.name || selected?.empId || "Exited employee"}</SheetTitle>
            <SheetDescription>Exited employee record. Identity fields come from the import source; operational notes can be updated by an administrator.</SheetDescription>
          </SheetHeader>
          {selected ? (
            <div className="mt-4 space-y-4 px-4 pb-6">
              <div className="grid grid-cols-2 gap-3 text-xs">
                {[
                  ["EMP ID", selected.empId],
                  ["Name", selected.name],
                  ["Manager", selected.manager],
                  ["Current Project", selected.currentProject],
                  ["Role", selected.role],
                  ["Designation", selected.designation],
                  ["Official Email", selected.officialEmail],
                  ["Work Mode", selected.workMode],
                  ["Work Location", selected.workLocation],
                  ["Start Date", displayDate(selected.startDate)],
                  ["End Date", displayDate(selected.endDate)],
                  ["1st Latest LWD", displayDate(selected.latestLwd1)],
                  ["2nd Latest LWD", displayDate(selected.latestLwd2)],
                  ["3rd LWD", displayDate(selected.latestLwd3)],
                  ["SAP Status", selected.sapStatus],
                  ["Notice/Status", selected.noticeStatus],
                  ["Language", selected.language],
                  ["Project 1", selected.project1],
                  ["Project 2", selected.project2],
                  ["Project 3", selected.project3],
                  ["Project 4", selected.project4],
                  ["Project 5", selected.project5],
                  ["Ops Sheet", selected.opsSheet],
                  ["Source Workbook", selected.sourceWorkbook],
                  ["Source Sheet", selected.sourceSheet],
                  ["Source Row", selected.sourceRowNumber != null ? String(selected.sourceRowNumber) : null],
                  ["Import Batch", selected.importBatchId],
                  ["Imported At", displayDate(selected.createdAt)],
                ].map(([label, value]) => (
                  <div key={String(label)}>
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</div>
                    <div className="mt-0.5 break-words text-foreground">{display(value)}</div>
                  </div>
                ))}
              </div>

              <div className="space-y-2 border-t border-border/60 pt-4">
                <div className="text-xs font-semibold">Operational notes</div>
                <label className="block text-[11px] text-muted-foreground">SAP Status</label>
                <Input value={editSapStatus} onChange={(e) => setEditSapStatus(e.target.value)} disabled={!canEdit} />
                <label className="block text-[11px] text-muted-foreground">Comments</label>
                <Textarea value={editComments} onChange={(e) => setEditComments(e.target.value)} disabled={!canEdit} rows={3} />
                <label className="block text-[11px] text-muted-foreground">Ops Comments</label>
                <Textarea value={editOpsComments} onChange={(e) => setEditOpsComments(e.target.value)} disabled={!canEdit} rows={4} />
                {canEdit ? (
                  <Button size="sm" onClick={() => void saveDetail()} disabled={savingDetail}>
                    {savingDetail ? "Saving…" : "Save notes"}
                  </Button>
                ) : (
                  <div className="text-[11px] text-muted-foreground">You have read-only access to this record.</div>
                )}
              </div>
            </div>
          ) : null}
        </SheetContent>
      </Sheet>

      {/* Import dialog */}
      <Dialog open={importOpen} onOpenChange={(o) => { setImportOpen(o); if (!o) resetImport(); }}>
        <DialogContent className="max-w-5xl max-h-[calc(100dvh-2rem)] overflow-hidden flex flex-col gap-0 p-0">
          <DialogHeader className="border-b border-border/60 px-5 py-4">
            <DialogTitle>Import Exited Employees</DialogTitle>
            <DialogDescription>Upload the exit workbook, review the detected rows, then confirm. Active Workforce Dump records are never modified.</DialogDescription>
          </DialogHeader>
          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4 text-xs">
            <div className="space-y-2">
              <div className="font-medium">1. Select workbook</div>
              <div
                className={cn("rounded-xl border border-dashed p-4 text-center", dragOver ? "border-primary bg-primary/5" : "border-border/70 bg-card/40")}
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => { e.preventDefault(); setDragOver(false); const f = e.dataTransfer.files?.[0] ?? null; if (f) void handleFile(f); }}
              >
                <div className="text-sm font-medium">Drag and drop an Excel workbook here</div>
                <div className="mt-1 text-muted-foreground">Supports .xlsx and .xls. The default sheet is Overall_Exit-List.</div>
                <div className="mt-3 flex items-center justify-center gap-2">
                  <Input ref={fileInputRef} type="file" accept=".xlsx,.xls,.xlsm" className="max-w-xs" onChange={(e) => { const f = e.target.files?.[0] ?? null; void handleFile(f); }} />
                  {importFile ? <Button variant="ghost" size="sm" onClick={resetImport}>Remove file</Button> : null}
                </div>
                {importFile ? <div className="mt-2 text-muted-foreground">Selected: <span className="font-medium text-foreground">{importFile.name}</span></div> : null}
              </div>
            </div>

            {preview ? (
              <>
                <div className="grid gap-3 md:grid-cols-[260px_1fr]">
                  <div className="space-y-2">
                    <div className="font-medium">2. Worksheet to import</div>
                    <Select value={importSheet} onValueChange={(v) => { const next = v ?? ""; setImportSheet(next); void runPreview(importFile, next); }}>
                      <SelectTrigger className="bg-card/60"><SelectValue placeholder="Select worksheet" /></SelectTrigger>
                      <SelectContent>
                        {(preview.sheets.length ? preview.sheets : [{ name: preview.sheetName, recordCount: preview.summary.totalRows, isDefault: true }]).map((s) => (
                          <SelectItem key={s.name} value={s.name}>{s.name} ({s.recordCount} records){s.isDefault ? " — default" : ""}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <div className="text-[11px] text-muted-foreground">Only the selected sheet will be imported. Pivot, metadata and raw workforce sheets are excluded automatically.</div>
                    {preview.sheets.length > 1 ? (
                      <div className="rounded-md border border-primary/20 bg-primary/5 px-2.5 py-2 text-[11px] text-foreground">
                        This workbook has multiple importable sheets. Confirm the selected sheet before importing.
                      </div>
                    ) : null}
                  </div>
                  <div className="space-y-2">
                    <div className="font-medium">3. Validation summary</div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                      {[
                        ["Detected", preview.summary.totalRows],
                        ["Valid", preview.summary.validRows],
                        ["Invalid", preview.summary.invalidRows],
                        ["Duplicates", preview.summary.duplicateEmpIds],
                        ["New", preview.summary.newRecords],
                        ["Will update", preview.summary.existingRecords],
                      ].map(([label, value]) => (
                        <div key={String(label)} className="rounded-lg border border-border/60 bg-card/50 px-3 py-2">
                          <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
                          <div className="mt-1 text-lg font-semibold tabular-nums">{formatNumber(Number(value))}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {preview.duplicateEmpIds.length > 0 ? (
                  <div className="rounded-lg border border-warning/30 bg-warning/5 px-3 py-2 text-warning-foreground">
                    Duplicate EMP IDs in file (these rows are excluded): {preview.duplicateEmpIds.join(", ")}
                  </div>
                ) : null}
                {preview.summary.invalidRows > 0 ? (
                  <div className="rounded-lg border border-warning/30 bg-warning/5 px-3 py-2 text-warning-foreground">
                    {formatNumber(preview.summary.invalidRows)} row(s) have validation issues and will be excluded. Valid rows can still be imported.
                  </div>
                ) : null}

                <div className="space-y-2">
                  <div className="font-medium">4. Preview (first {preview.rows.length} rows)</div>
                  <div className="max-h-[320px] overflow-auto rounded-lg border border-border/60">
                    <Table className="min-w-[1200px] text-[11px]">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Row</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Action</TableHead>
                          <TableHead>EMP ID</TableHead>
                          <TableHead>Name</TableHead>
                          <TableHead>Project</TableHead>
                          <TableHead>End Date</TableHead>
                          <TableHead>Errors</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {preview.rows.map((r) => (
                          <TableRow key={r.rowNumber}>
                            <TableCell>{r.rowNumber}</TableCell>
                            <TableCell>
                              <Badge variant="outline" className={cn("text-[10px]", r.status === "valid" ? "border-success/30 text-success" : "border-danger/30 text-danger")}>{r.status}</Badge>
                            </TableCell>
                            <TableCell className="text-muted-foreground">{r.action || "—"}</TableCell>
                            <TableCell className="font-medium">{display(r.values.emp_id)}</TableCell>
                            <TableCell>{display(r.values.name)}</TableCell>
                            <TableCell>{display(r.values.current_project)}</TableCell>
                            <TableCell>{display(r.values.end_date)}</TableCell>
                            <TableCell className="max-w-[320px] whitespace-normal text-danger">{r.errors.length ? r.errors.join("; ") : "—"}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              </>
            ) : (
              <div className="rounded-lg border border-border/60 bg-card/30 px-4 py-6 text-center text-muted-foreground">
                {previewing ? "Reading workbook and validating rows…" : "Select a workbook to generate a preview. Nothing is imported until you confirm."}
              </div>
            )}
          </div>
          <DialogFooter className="border-t border-border/60 px-5 py-3 sm:justify-between">
            <div className="text-[11px] text-muted-foreground">
              {preview ? `File: ${preview.fileName} · Sheet: ${preview.sheetName}` : "No file selected"}
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={() => { setImportOpen(false); resetImport(); }}>Cancel</Button>
              <Button variant="outline" onClick={() => void runPreview()} disabled={!importFile || previewing || committing}>
                {previewing ? "Previewing…" : "Preview / Refresh"}
              </Button>
              <Button onClick={() => void commitImport()} disabled={!preview || preview.summary.validRows <= 0 || previewing || committing}>
                {committing ? "Importing…" : `Confirm Import (${preview?.sheetName ?? "sheet"})`}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Import history dialog */}
      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent className="max-w-5xl max-h-[calc(100dvh-2rem)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Import history</DialogTitle>
            <DialogDescription>Audit trail for exited employee workbook imports. Existing records are updated by EMP ID; no records are deleted by re-import.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {history.length === 0 ? (
              <div className="text-sm text-muted-foreground">No imports yet.</div>
            ) : (
              <div className="overflow-auto rounded-lg border border-border/60">
                <Table className="text-xs min-w-[900px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Imported at</TableHead>
                      <TableHead>File</TableHead>
                      <TableHead>Sheet</TableHead>
                      <TableHead>Total</TableHead>
                      <TableHead>New</TableHead>
                      <TableHead>Updated</TableHead>
                      <TableHead>Failed</TableHead>
                      <TableHead>User</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {history.map((h) => (
                      <TableRow key={h.id}>
                        <TableCell>{displayDate(h.importedAt)}</TableCell>
                        <TableCell className="max-w-[220px] truncate" title={h.fileName || ""}>{display(h.fileName)}</TableCell>
                        <TableCell>{display(h.sheetName)}</TableCell>
                        <TableCell className="tabular-nums">{h.totalRows}</TableCell>
                        <TableCell className="tabular-nums">{h.newEmployees}</TableCell>
                        <TableCell className="tabular-nums">{h.updatedEmployees}</TableCell>
                        <TableCell className="tabular-nums">{h.invalidRows}</TableCell>
                        <TableCell>{display(h.importedBy)}</TableCell>
                        <TableCell><Badge variant="outline" className="text-[10px]">{h.status}</Badge></TableCell>
                        <TableCell>
                          <Button variant="ghost" size="xs" onClick={async () => {
                            try {
                              const res = await apiFetch<{ data: ImportBatch }>(`/exited-employees/import/history/${encodeURIComponent(h.batchId)}`);
                              setHistoryDetail(res.data);
                            } catch (err) {
                              toast.error("Could not load import details", { description: err instanceof Error ? err.message : String(err) });
                            }
                          }}>Details</Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}

            {historyDetail ? (
              <div className="rounded-lg border border-border/60 bg-card/40 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-medium">Import details: {historyDetail.fileName}</div>
                  <Button variant="ghost" size="xs" onClick={() => setHistoryDetail(null)}>Close</Button>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-[11px]">
                  <div><span className="text-muted-foreground">Batch:</span> <span className="font-mono">{historyDetail.batchId}</span></div>
                  <div><span className="text-muted-foreground">Sheet:</span> {display(historyDetail.sheetName)}</div>
                  <div><span className="text-muted-foreground">Valid:</span> {historyDetail.validRows}</div>
                  <div><span className="text-muted-foreground">Invalid:</span> {historyDetail.invalidRows}</div>
                </div>
                {Array.isArray(historyDetail.details?.rows) && historyDetail.details!.rows!.length > 0 ? (
                  <div className="max-h-[260px] overflow-auto rounded border border-border/60">
                    <Table className="text-[11px] min-w-[900px]">
                      <TableHeader><TableRow><TableHead>Row</TableHead><TableHead>Status</TableHead><TableHead>Action</TableHead><TableHead>EMP ID</TableHead><TableHead>Name</TableHead><TableHead>Errors</TableHead></TableRow></TableHeader>
                      <TableBody>
                        {historyDetail.details!.rows!.slice(0, 200).map((r) => (
                          <TableRow key={r.rowNumber}>
                            <TableCell>{r.rowNumber}</TableCell>
                            <TableCell>{r.status}</TableCell>
                            <TableCell>{r.action || "—"}</TableCell>
                            <TableCell>{display(r.values?.emp_id)}</TableCell>
                            <TableCell>{display(r.values?.name)}</TableCell>
                            <TableCell className="text-danger">{(r.errors || []).join("; ") || "—"}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>

      {/* Permanent delete confirmation (SUPERUSER only) */}
      <Dialog
        open={deleteOpen}
        onOpenChange={(o) => {
          if (deleting) return;
          setDeleteOpen(o);
          if (!o) setDeleteConfirmText("");
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Permanently Delete Employee Records?</DialogTitle>
            <DialogDescription>
              This action permanently removes exited employee records from the database. It cannot be undone from the application.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 text-sm">
            <div className="rounded-xl border border-danger/20 bg-danger/[0.04] px-4 py-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-danger/80">Selected for permanent deletion</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-danger">
                {formatNumber(deleteMode === "filtered" ? total : selectedCount)}
                <span className="ml-2 text-sm font-medium text-danger/80">
                  record{(deleteMode === "filtered" ? total : selectedCount) === 1 ? "" : "s"}
                </span>
              </div>
              <div className="mt-2 text-[12px] leading-relaxed text-muted-foreground">
                {deleteMode === "filtered"
                  ? "All records matching the current filters will be deleted."
                  : "Only the records you explicitly selected will be deleted."}
              </div>
            </div>

            <div className="rounded-xl border border-border/70 bg-muted/20 px-4 py-3 text-[12px] leading-relaxed text-foreground/90">
              <p className="font-medium text-foreground">Warning: permanent database deletion</p>
              <p className="mt-1 text-muted-foreground">
                These records will be permanently deleted from the database and cannot be recovered through the application.
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-muted-foreground">
                <li>Only exited employee records are affected.</li>
                <li>Active Workforce / Employee Directory records are not deleted.</li>
                <li>This action will be recorded in the Audit Log.</li>
              </ul>
            </div>

            <div className="space-y-2">
              <label htmlFor="delete-confirm-input" className="block text-[12px] font-medium text-foreground">
                Type <span className="font-mono font-semibold text-danger">DELETE</span> to confirm
              </label>
              <Input
                id="delete-confirm-input"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="DELETE"
                autoComplete="off"
                spellCheck={false}
                disabled={deleting}
                className="font-mono"
                aria-describedby="delete-confirm-help"
              />
              <p id="delete-confirm-help" className="text-[11px] text-muted-foreground">
                The Permanently Delete button is enabled only after typing DELETE exactly.
              </p>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:justify-end">
            <Button variant="outline" onClick={() => setDeleteOpen(false)} disabled={deleting}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => void confirmPermanentDelete()}
              disabled={deleting || deleteConfirmText.trim() !== "DELETE" || (deleteMode === "filtered" ? total <= 0 : selectedCount <= 0)}
            >
              {deleting ? "Deleting…" : "Permanently Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Permanent delete ALL exited employee data (separate action) */}
      <Dialog
        open={deleteAllOpen}
        onOpenChange={(o) => {
          if (deletingAll) return;
          setDeleteAllOpen(o);
          if (!o) setDeleteAllConfirmText("");
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Permanently Delete All Exited Employee Data?</DialogTitle>
            <DialogDescription>
              This action will permanently delete all exited employee records from the database. This operation cannot be undone. Active workforce records and other dashboard modules will remain unaffected.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 text-sm">
            <div className="rounded-xl border border-danger/20 bg-danger/[0.04] px-4 py-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-danger/80">Records to be permanently deleted</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-danger">
                {formatNumber(deleteAllExpectedCount)}
                <span className="ml-2 text-sm font-medium text-danger/80">exited employee records</span>
              </div>
              <div className="mt-2 text-[12px] leading-relaxed text-muted-foreground">
                This deletes all exited employee records in the database (not just the current page/filter).
              </div>
            </div>

            <div className="rounded-xl border border-border/70 bg-muted/20 px-4 py-3 text-[12px] leading-relaxed text-foreground/90">
              <p className="font-medium text-foreground">Warning: irreversible database deletion</p>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-muted-foreground">
                <li>Only the exited employee table records are deleted.</li>
                <li>Active Workforce / Workforce Dump / Grade History / Employment Movement / Projects / Users / Audit Logs remain unchanged.</li>
                <li>Import History remains available.</li>
                <li>This action is recorded in the Audit Log.</li>
              </ul>
            </div>

            <div className="space-y-2">
              <label htmlFor="delete-all-confirm-input" className="block text-[12px] font-medium text-foreground">
                Type <span className="font-mono font-semibold text-danger">DELETE ALL EXITED DATA</span> to confirm
              </label>
              <Input
                id="delete-all-confirm-input"
                value={deleteAllConfirmText}
                onChange={(e) => setDeleteAllConfirmText(e.target.value)}
                placeholder="DELETE ALL EXITED DATA"
                autoComplete="off"
                spellCheck={false}
                disabled={deletingAll}
                className="font-mono"
                aria-describedby="delete-all-confirm-help"
              />
              <p id="delete-all-confirm-help" className="text-[11px] text-muted-foreground">
                The Permanently Delete button is enabled only after typing the exact phrase.
              </p>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:justify-end">
            <Button variant="outline" onClick={() => setDeleteAllOpen(false)} disabled={deletingAll}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => void confirmPermanentDeleteAll()}
              disabled={deletingAll || deleteAllConfirmText.trim() !== "DELETE ALL EXITED DATA"}
              className="bg-red-700 hover:bg-red-800"
            >
              {deletingAll ? "Deleting…" : "Permanently Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
