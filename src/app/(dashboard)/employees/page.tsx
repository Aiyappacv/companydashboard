"use client";

import * as React from "react";
import {
  AlertTriangle,
  Clock3,
  Columns3,
  Contact,
  Download,
  FileUp,
  Filter,
  Plus,
  Rows3,
  SearchX,
  ShieldAlert,
  Trash2,
  UserRoundCheck,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { useDashboard } from "@/components/providers/dashboard-provider";
import { useAuth } from "@/components/providers/auth-provider";
import { apiFetch, apiFetchBlob } from "@/lib/api/client";
import { notifyDashboardDataChanged } from "@/lib/data-events";
import { PageHeader, Panel } from "@/components/dashboard/page-header";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { AvatarChip } from "@/components/dashboard/avatar";
import { EmployeeDrawer } from "@/components/dashboard/employee-drawer";
import { ImportDetailsDialog } from "@/components/dashboard/import-details-dialog";
import { EmptyState } from "@/components/dashboard/states";
import { Pagination, SearchInput, SortHeader, useTableState } from "@/components/dashboard/table-tools";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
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
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatNumber } from "@/lib/utils/format";
import { formatTimestampInLocalZone } from "@/lib/utils/date";
import { downloadXlsxWorkbook } from "@/lib/export/xlsx";
import { cn } from "@/lib/utils";
import type { Employee, EmployeeCustomFieldDef, WorkforceDumpLastUpdate } from "@/types";

/** The 23 columns of the December 2026 employee directory, in source order. */
const DIRECTORY_COLUMNS = [
  { key: "sno", label: "S.No" },
  { key: "empId", label: "EMP ID" },
  { key: "name", label: "Name" },
  { key: "manager", label: "Manager" },
  { key: "currentProject", label: "Current Project" },
  { key: "role", label: "Role" },
  { key: "email", label: "Official Email ID" },
  { key: "designation", label: "Designation" },
  { key: "workMode", label: "Work Mode" },
  { key: "workLocation", label: "Work Location" },
  { key: "startDate", label: "Start Date" },
  { key: "endDate", label: "End date" },
  { key: "sapStatus", label: "SAP Status" },
  { key: "firstLwd", label: "1st LWD" },
  { key: "secondLwd", label: "2nd LWD" },
  { key: "thirdLwd", label: "3rd LWD" },
  { key: "project1", label: "Project 1" },
  { key: "project2", label: "Project 2" },
  { key: "project3", label: "Project 3" },
  { key: "project4", label: "Project 4" },
  { key: "project5", label: "Project 5" },
  { key: "language", label: "Language" },
  { key: "opsComments", label: "Ops Comments" },
] as const;

const IMPORT_DETAIL_HEADERS = ["Row", "EMP ID", "Name", "Email", "Project", "Manager", "Status/Reason"] as const;

type SystemSortKey = (typeof DIRECTORY_COLUMNS)[number]["key"];
type SortKey = SystemSortKey | string;
type ColumnVisibility = Record<string, boolean>;

/** Map an import-detail row (added/skipped/conflict) to the Excel export shape. */
function toImportDetailExportRows(rows: Array<Record<string, unknown>>) {
  const text = (value: unknown) => (value == null ? "" : String(value));
  return rows.map((row) => ({
    Row: text(row.row),
    "EMP ID": text(row.empId),
    Name: text(row.name),
    Email: text(row.email),
    Project: text(row.currentProject),
    Manager: text(row.manager),
    "Status/Reason": text(row.reason ?? row.action ?? row.status),
  }));
}

const INITIAL_VISIBILITY = Object.fromEntries(
  DIRECTORY_COLUMNS.map((column) => [column.key, true]),
) as ColumnVisibility;

function valueOrDash(value: string | null | undefined): string {
  const text = (value ?? "").trim();
  if (!text || text === "-" || text.toLowerCase() === "n/a") return "—";
  return text;
}

type ImportHistoryEntry = {
  id?: string;
  fileName?: string | null;
  status?: string | null;
  totalRows?: number | null;
  validRows?: number | null;
  errorRows?: number | null;
  duplicateRows?: number | null;
  insertedRows?: number | null;
  updatedRows?: number | null;
  createdAt?: string | null;
  committedAt?: string | null;
  summary?: Record<string, unknown> | null;
};

type EmployeeFormState = {
  name: string;
  email: string;
  officialEmail: string;
  sourceEmployeeId: string;
  designation: string;
  employmentType: "FTE" | "Contract" | "Other";
  employmentCategory: string;
  location: string;
  workLocation: string;
  workMode: string;
  managerName: string;
  currentProject: string;
  joinedOn: string;
  employmentEndDate: string;
  sapStatus: string;
  firstLwd: string;
  secondLwd: string;
  thirdLwd: string;
  language: string;
  opsComments: string;
  customValues: Record<string, string>;
};

const EMPTY_FORM: EmployeeFormState = {
  name: "",
  email: "",
  officialEmail: "",
  sourceEmployeeId: "",
  designation: "",
  employmentType: "Other",
  employmentCategory: "",
  location: "",
  workLocation: "",
  workMode: "",
  managerName: "",
  currentProject: "",
  joinedOn: "",
  employmentEndDate: "",
  sapStatus: "",
  firstLwd: "",
  secondLwd: "",
  thirdLwd: "",
  language: "",
  opsComments: "",
  customValues: {},
};

function formFromEmployee(employee: Employee, fields: EmployeeCustomFieldDef[]): EmployeeFormState {
  const customValues: Record<string, string> = {};
  for (const field of fields) customValues[field.id] = String(employee.customValues?.[field.id] ?? "");
  return {
    name: employee.name ?? "",
    email: employee.email ?? "",
    officialEmail: employee.officialEmail ?? employee.email ?? "",
    sourceEmployeeId: employee.sourceEmployeeId ?? "",
    designation: employee.designation ?? "",
    employmentType: employee.employmentType ?? "Other",
    employmentCategory: employee.employmentCategory ?? "",
    location: employee.location ?? "",
    workLocation: employee.normalizedLocation ?? employee.location ?? "",
    workMode: employee.workMode ?? "",
    managerName: employee.managerName ?? "",
    currentProject: employee.lob ?? "",
    joinedOn: employee.joinedOn ?? "",
    employmentEndDate: employee.employmentEndDate ?? "",
    sapStatus: employee.sapStatus ?? "",
    firstLwd: employee.firstLwd ?? employee.firstLwdRaw ?? "",
    secondLwd: employee.secondLwd ?? employee.secondLwdRaw ?? "",
    thirdLwd: employee.thirdLwd ?? employee.thirdLwdRaw ?? "",
    language: employee.language ?? "",
    opsComments: employee.opsComments ?? "",
    customValues,
  };
}

export default function EmployeeDirectoryPage() {
  const { model, projectsById, resetFilters, refresh } = useDashboard();
  const { hasPermission } = useAuth();
  const canWrite = hasPermission("employees.write");
  const canDelete = hasPermission("employees.delete");

  const [lastUpdate, setLastUpdate] = React.useState<WorkforceDumpLastUpdate | null>(null);
  const [lastUpdateError, setLastUpdateError] = React.useState(false);

  const loadLastUpdate = React.useCallback(async () => {
    try {
      const res = await apiFetch<{ data: WorkforceDumpLastUpdate }>("/workforce-dump/last-update");
      setLastUpdate(res.data);
      setLastUpdateError(false);
    } catch {
      setLastUpdateError(true);
    }
  }, []);

  // One read on mount; subsequent reads only after this view's mutations.
  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch<{ data: WorkforceDumpLastUpdate }>("/workforce-dump/last-update");
        if (!cancelled) {
          setLastUpdate(res.data);
          setLastUpdateError(false);
        }
      } catch {
        if (!cancelled) setLastUpdateError(true);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const lastUpdateDisplay = React.useMemo(() => {
    if (lastUpdateError && !lastUpdate) {
      return {
        value: "Unavailable",
        hint: "Could not load last successful import time",
        isStale: true,
        warning: null as string | null,
        user: null as string | null,
      };
    }
    if (!lastUpdate || !lastUpdate.lastUpdatedAt) {
      return {
        value: "No successful import recorded",
        hint: "No successful Workforce Dump import has been recorded",
        isStale: true,
        warning: "Update overdue — more than 3 days",
        user: null as string | null,
      };
    }
    const local = formatTimestampInLocalZone(lastUpdate.lastUpdatedAt);
    const warning = lastUpdate.isStale ? "Update overdue — more than 3 days" : null;
    return {
      value: local.date,
      hint: `${local.time} ${local.timeZone}`,
      isStale: lastUpdate.isStale,
      warning,
      user: lastUpdate.updatedBy,
    };
  }, [lastUpdate, lastUpdateError]);

  // Refresh this view and broadcast the change so every other open dashboard
  // view/tab picks up imports and edits immediately.
  const refreshAll = React.useCallback(async () => {
    await refresh();
    await loadLastUpdate();
    notifyDashboardDataChanged();
  }, [refresh, loadLastUpdate]);
  const [query, setQuery] = React.useState("");
  const [designation, setDesignation] = React.useState("all");
  const [role, setRole] = React.useState("all");
  const [sapStatus, setSapStatus] = React.useState("all");
  const [workMode, setWorkMode] = React.useState("all");
  const [location, setLocation] = React.useState("all");
  const [currentProject, setCurrentProject] = React.useState("all");
  const [selected, setSelected] = React.useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [addOpen, setAddOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [form, setForm] = React.useState<EmployeeFormState>(EMPTY_FORM);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [importOpen, setImportOpen] = React.useState(false);
  const [importDetailsOpen, setImportDetailsOpen] = React.useState(false);
  const [importFile, setImportFile] = React.useState<File | null>(null);
  const [importPreview, setImportPreview] = React.useState<Record<string, unknown> | null>(null);
  const [latestImport, setLatestImport] = React.useState<ImportHistoryEntry | null>(null);
  const [pivotData, setPivotData] = React.useState<Record<string, unknown> | null>(null);
  const [importResultTab, setImportResultTab] = React.useState<"added" | "skipped" | "conflicts">("added");
  const [importing, setImporting] = React.useState(false);
  const [committing, setCommitting] = React.useState(false);
  const [duplicateEmailDialogOpen, setDuplicateEmailDialogOpen] = React.useState(false);
  const [visible, setVisible] = React.useState<ColumnVisibility>(INITIAL_VISIBILITY);
  const table = useTableState<SortKey>("name");

  const [customFields, setCustomFields] = React.useState<EmployeeCustomFieldDef[]>([]);
  const [selectedRowIds, setSelectedRowIds] = React.useState<Set<string>>(new Set());
  const [removeOpen, setRemoveOpen] = React.useState(false);
  const [removeText, setRemoveText] = React.useState("");
  const [removeAcknowledge, setRemoveAcknowledge] = React.useState(false);
  const [removing, setRemoving] = React.useState(false);
  const [deleteRowsOpen, setDeleteRowsOpen] = React.useState(false);
  const [deletingRows, setDeletingRows] = React.useState(false);
  const [addColumnOpen, setAddColumnOpen] = React.useState(false);
  const [newColumnLabel, setNewColumnLabel] = React.useState("");
  const [newColumnType, setNewColumnType] = React.useState<EmployeeCustomFieldDef["dataType"]>("text");
  const [newColumnOptions, setNewColumnOptions] = React.useState("");
  const [addingColumn, setAddingColumn] = React.useState(false);
  const [deleteColumnOpen, setDeleteColumnOpen] = React.useState(false);
  const [deleteColumnId, setDeleteColumnId] = React.useState("");
  const [deletingColumn, setDeletingColumn] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);
  const [inlineEdit, setInlineEdit] = React.useState<{ rowId: string; fieldId: string; value: string } | null>(null);
  const [inlineSaving, setInlineSaving] = React.useState(false);

  const loadCustomFields = React.useCallback(async () => {
    try {
      const res = await apiFetch<{ data: EmployeeCustomFieldDef[] }>("/employees/custom-fields");
      setCustomFields(res.data || []);
    } catch {
      // keep UI usable if endpoint unavailable
    }
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch<{ data: EmployeeCustomFieldDef[] }>("/employees/custom-fields");
        if (!cancelled) setCustomFields(res.data || []);
      } catch {
        // ignore
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const fetchLatestImport = React.useCallback(async (): Promise<ImportHistoryEntry | null> => {
    try {
      const res = await apiFetch<{ data: ImportHistoryEntry[] }>("/imports/employees/history");
      return Array.isArray(res.data) ? res.data[0] ?? null : null;
    } catch {
      // Keep the current-session summary when history is unavailable.
      return null;
    }
  }, []);

  const loadLatestImport = React.useCallback(async () => {
    const latest = await fetchLatestImport();
    // Keep the last known import visible if a poll fails transiently.
    if (latest) setLatestImport(latest);
  }, [fetchLatestImport]);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      const latest = await fetchLatestImport();
      if (!cancelled) setLatestImport(latest);
    })();
    return () => { cancelled = true; };
  }, [fetchLatestImport]);

  // Keep the KPI and the open details dialog pointed at the newest upload.
  React.useEffect(() => {
    if (!importDetailsOpen) return;
    const timer = window.setInterval(() => { void loadLatestImport(); }, 4000);
    return () => { window.clearInterval(timer); };
  }, [importDetailsOpen, loadLatestImport]);

  const toggleRowSelection = (id: string, checked: boolean) => {
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id); else next.delete(id);
      return next;
    });
  };
  const clearSelection = () => setSelectedRowIds(new Set());


  const currentProjectOf = React.useCallback(
    (employee: Employee) =>
      (employee.lob ?? "").trim() ||
      (employee.currentProjectId
        ? projectsById.get(employee.currentProjectId)?.name ?? ""
        : ""),
    [projectsById],
  );

  const managerOf = React.useCallback(
    (employee: Employee) =>
      (employee.managerName ?? "").trim() ||
      model.allEmployees.find((candidate) => candidate.id === employee.managerId)?.name ||
      "",
    [model.allEmployees],
  );

  const slotOf = React.useCallback(
    (employee: Employee, slot: number) =>
      employee.projectHistory?.find((history) => history.slot === slot)?.projectName ?? "",
    [],
  );

  const workLocationOf = React.useCallback(
    (employee: Employee) =>
      (employee.normalizedLocation ?? "").trim() || employee.location || "",
    [],
  );

  const optionList = React.useCallback(
    (values: Array<string | null | undefined>) =>
      [...new Set(values.map((value) => (value ?? "").trim()).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b),
      ),
    [],
  );

  const designations = React.useMemo(
    () => optionList(model.employees.map((employee) => employee.designation)),
    [model.employees, optionList],
  );
  const roles = React.useMemo(
    () => optionList(model.employees.map((employee) => employee.employmentCategory)),
    [model.employees, optionList],
  );
  const sapStatuses = React.useMemo(
    () => optionList(model.employees.map((employee) => employee.sapStatus)),
    [model.employees, optionList],
  );
  const workModes = React.useMemo(
    () => optionList(model.employees.map((employee) => employee.workMode)),
    [model.employees, optionList],
  );
  const locations = React.useMemo(
    () => optionList(model.employees.map((employee) => workLocationOf(employee))),
    [model.employees, optionList, workLocationOf],
  );
  const currentProjects = React.useMemo(
    () => optionList(model.employees.map((employee) => currentProjectOf(employee))),
    [model.employees, optionList, currentProjectOf],
  );

  const filtered = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return model.employees.filter((employee) => {
      if (designation !== "all" && employee.designation !== designation) return false;
      if (role !== "all" && (employee.employmentCategory ?? "") !== role) return false;
      if (sapStatus !== "all" && (employee.sapStatus ?? "") !== sapStatus) return false;
      if (workMode !== "all" && (employee.workMode ?? "") !== workMode) return false;
      if (location !== "all" && workLocationOf(employee) !== location) return false;
      if (currentProject !== "all" && currentProjectOf(employee) !== currentProject) return false;
      if (!needle) return true;
      const haystack = `${employee.sourceEmployeeId ?? ""} ${employee.name} ${employee.officialEmail ?? employee.email}`;
      return haystack.toLowerCase().includes(needle);
    });
  }, [
    model.employees,
    designation,
    role,
    sapStatus,
    workMode,
    location,
    currentProject,
    query,
    currentProjectOf,
    workLocationOf,
  ]);

  const sortValue = React.useCallback(
    (employee: Employee, key: SortKey): string | number => {
      const custom = customFields.find((f) => f.id === key);
      if (custom) return employee.customValues?.[custom.id] ?? "";
      switch (key as SystemSortKey) {
        case "sno":
          return employee.sourceSno ?? 0;
        case "empId":
          return employee.sourceEmployeeId ?? "";
        case "name":
          return employee.name;
        case "manager":
          return managerOf(employee);
        case "currentProject":
          return currentProjectOf(employee);
        case "role":
          return employee.employmentCategory ?? "";
        case "email":
          return employee.officialEmail ?? employee.email;
        case "designation":
          return employee.designation;
        case "workMode":
          return employee.workMode ?? "";
        case "workLocation":
          return workLocationOf(employee);
        case "startDate":
          return employee.joinedOn ?? "";
        case "endDate":
          return employee.employmentEndDate ?? "";
        case "sapStatus":
          return employee.sapStatus ?? "";
        case "firstLwd":
          return employee.firstLwd ?? employee.firstLwdRaw ?? "";
        case "secondLwd":
          return employee.secondLwd ?? employee.secondLwdRaw ?? "";
        case "thirdLwd":
          return employee.thirdLwd ?? employee.thirdLwdRaw ?? "";
        case "project1":
          return slotOf(employee, 1);
        case "project2":
          return slotOf(employee, 2);
        case "project3":
          return slotOf(employee, 3);
        case "project4":
          return slotOf(employee, 4);
        case "project5":
          return slotOf(employee, 5);
        case "language":
          return employee.language ?? "";
        case "opsComments":
          return employee.opsComments ?? "";
        default:
          return "";
      }
    },
    [currentProjectOf, managerOf, slotOf, workLocationOf, customFields],
  );

  const sorted = React.useMemo(() => {
    const direction = table.sort.direction === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const left = sortValue(a, table.sort.column);
      const right = sortValue(b, table.sort.column);
      if (typeof left === "number" && typeof right === "number") {
        return (left - right) * direction;
      }
      return String(left).localeCompare(String(right), undefined, { numeric: true }) * direction;
    });
  }, [filtered, sortValue, table.sort]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / table.pageSize));
  const safePage = Math.min(table.page, pageCount);
  const pageRows = sorted.slice((safePage - 1) * table.pageSize, safePage * table.pageSize);

  const counts = React.useMemo(
    () => ({
      deployed: model.employees.filter((employee) => currentProjectOf(employee)).length,
      contractors: model.employees.filter((employee) => employee.employmentType === "Contract").length,
      review: model.employees.filter((employee) => employee.needsReview).length,
    }),
    [model.employees, currentProjectOf],
  );

  const latestImportDetails = React.useMemo(() => {
    if (!latestImport) return null;
    const summary = (latestImport.summary ?? {}) as Record<string, unknown>;
    const committed = latestImport.status === "committed";
    const totalRows = Number(latestImport.totalRows ?? summary.totalRows ?? 0);
    const inserted = Number(latestImport.insertedRows ?? summary.inserted ?? 0);
    const skipped = Number(summary.skipped ?? latestImport.duplicateRows ?? 0);
    const valid = Number(latestImport.validRows ?? 0);
    const errors = Number(latestImport.errorRows ?? 0);
    const at = latestImport.committedAt ?? latestImport.createdAt ?? "";
    return {
      fileName: latestImport.fileName || "Employee import",
      totalRows,
      meta: committed
        ? `${formatNumber(inserted)} added · ${formatNumber(skipped)} skipped`
        : `${formatNumber(valid)} valid · ${formatNumber(errors)} errors`,
      at: at ? new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "",
    };
  }, [latestImport]);

  const clearFilters = () => {
    setQuery("");
    setDesignation("all");
    setRole("all");
    setSapStatus("all");
    setWorkMode("all");
    setLocation("all");
    setCurrentProject("all");
    table.resetPage();
  };

  const allColumns = React.useMemo(
    () => [
      ...DIRECTORY_COLUMNS.map((c) => ({ ...c, system: true as const })),
      ...customFields.map((f) => ({ key: f.id, label: f.label, system: false as const, field: f })),
    ],
    [customFields],
  );

  const mergedVisible = React.useMemo(() => {
    const next = { ...visible };
    for (const c of allColumns) if (!(c.key in next)) next[c.key] = true;
    for (const k of Object.keys(next)) {
      if (!allColumns.some((c) => c.key === k) && !(k in INITIAL_VISIBILITY)) delete next[k];
    }
    return next;
  }, [visible, allColumns]);

  const visibleColumns = allColumns.filter((column) => mergedVisible[column.key] !== false);
  const visibleCount = visibleColumns.length;

  const toggleColumn = (key: string, checked: boolean) => {
    setVisible((current) => {
      const next = { ...current, [key]: checked };
      if (!Object.values(next).some(Boolean)) return current;
      return next;
    });
  };

  async function downloadExport() {
    setExporting(true);
    try {
      const params = new URLSearchParams();
      // Export current displayed/filtered rows (actual persisted DB records).
      if (sorted.length > 0 && sorted.length < model.allEmployees.length) {
        params.set("ids", sorted.map((e) => e.id).join(","));
      }
      const path = `/employees/export${params.toString() ? `?${params.toString()}` : ""}`;
      const { blob, filename } = await apiFetchBlob(path);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename || `employee-directory-${new Date().toISOString().slice(0,10)}.xlsx`;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
      toast.success("Export ready", { description: `${sorted.length} row(s) exported from the database.` });
    } catch (err: unknown) {
      const status = (err as { status?: number } | null)?.status;
      const message = err instanceof Error ? err.message : String(err);
      if (status === 401) {
        toast.error("Authentication required", { description: "Your session expired. Please sign in again and retry the export." });
      } else {
        toast.error("Export failed", { description: message });
      }
    } finally {
      setExporting(false);
    }
  }

  async function submitEmployee(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = { ...form, location: form.workLocation || form.location, officialEmail: form.officialEmail || form.email };
      if (editingId) {
        await apiFetch(`/employees/${editingId}`, { method: "PATCH", body: JSON.stringify(payload) });
        toast.success("Employee updated");
      } else {
        await apiFetch("/employees", { method: "POST", body: JSON.stringify(payload) });
        toast.success("Employee added");
      }
      setAddOpen(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      await refreshAll();
      await loadCustomFields();
    } catch (err: unknown) {
      toast.error(editingId ? "Update failed" : "Create failed", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setSaving(false);
    }
  }

  function openAdd() {
    setEditingId(null);
    setForm({ ...EMPTY_FORM, customValues: Object.fromEntries(customFields.map((f) => [f.id, ""])) });
    setAddOpen(true);
  }

  function openEdit(employee: Employee) {
    setEditingId(employee.id);
    setForm(formFromEmployee(employee, customFields));
    setAddOpen(true);
  }

  async function saveInlineCustomValue() {
    if (!inlineEdit) return;
    setInlineSaving(true);
    try {
      await apiFetch(`/employees/${inlineEdit.rowId}/custom-values`, { method: "PATCH", body: JSON.stringify({ values: { [inlineEdit.fieldId]: inlineEdit.value } }) });
      toast.success("Value saved");
      setInlineEdit(null);
      await refreshAll();
    } catch (err: unknown) {
      toast.error("Save failed", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setInlineSaving(false);
    }
  }

  async function createCustomColumn() {
    const label = newColumnLabel.trim();
    if (!label) { toast.error("Column name is required"); return; }
    setAddingColumn(true);
    try {
      const options = newColumnType === "dropdown" ? newColumnOptions.split(",").map((s) => s.trim()).filter(Boolean) : [];
      await apiFetch("/employees/custom-fields", { method: "POST", body: JSON.stringify({ label, dataType: newColumnType, options }) });
      toast.success("Column added", { description: `"${label}" is now available for all employee rows.` });
      setAddColumnOpen(false);
      setNewColumnLabel(""); setNewColumnType("text"); setNewColumnOptions("");
      await loadCustomFields();
      await refreshAll();
    } catch (err: unknown) {
      toast.error("Could not add column", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setAddingColumn(false);
    }
  }

  async function deleteCustomColumn() {
    if (!deleteColumnId) { toast.error("Select a custom column"); return; }
    setDeletingColumn(true);
    try {
      const res = await apiFetch<{ deletedValues?: number; label?: string }>(`/employees/custom-fields/${deleteColumnId}`, { method: "DELETE" });
      toast.success("Column deleted", { description: `"${res.label ?? "Column"}" and ${res.deletedValues ?? 0} value(s) permanently removed.` });
      setDeleteColumnOpen(false);
      setDeleteColumnId("");
      await loadCustomFields();
      await refreshAll();
    } catch (err: unknown) {
      toast.error("Could not delete column", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setDeletingColumn(false);
    }
  }

  async function deleteSelectedRows() {
    const ids = Array.from(selectedRowIds);
    if (ids.length === 0) return;
    setDeletingRows(true);
    try {
      const res = await apiFetch<{ deleted: number }>("/employees/bulk-delete", { method: "POST", body: JSON.stringify({ employeeCodes: ids, confirm: true }) });
      toast.success("Rows deleted", { description: `${res.deleted} employee record(s) permanently deleted.` });
      setDeleteRowsOpen(false);
      clearSelection();
      await refreshAll();
    } catch (err: unknown) {
      toast.error("Delete failed", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setDeletingRows(false);
    }
  }

  async function removeAllData() {
    if (removeText.trim().toUpperCase() !== "REMOVE DATA" || !removeAcknowledge) {
      toast.error("Confirmation required", { description: 'Type "REMOVE DATA" and acknowledge the warning.' });
      return;
    }
    setRemoving(true);
    try {
      const res = await apiFetch<{ deleted: number }>("/employees/remove-all", { method: "POST", body: JSON.stringify({ confirm: true, confirmText: removeText }) });
      toast.success("Employee directory data removed", { description: `${res.deleted} record(s) permanently deleted. Column definitions were preserved.` });
      setRemoveOpen(false);
      setRemoveText(""); setRemoveAcknowledge(false);
      setLatestImport(null);
      setImportPreview(null);
      setImportDetailsOpen(false);
      clearSelection();
      await refreshAll();
      await loadCustomFields();
    } catch (err: unknown) {
      toast.error("Remove data failed", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setRemoving(false);
    }
  }


;

  const hasLocalFilters =
    query !== "" ||
    designation !== "all" ||
    role !== "all" ||
    sapStatus !== "all" ||
    workMode !== "all" ||
    location !== "all" ||
    currentProject !== "all";


  function renderCell(employee: Employee, key: SortKey): React.ReactNode {
    const custom = customFields.find((f) => f.id === key);
    if (custom) {
      const value = employee.customValues?.[custom.id] ?? "";
      const isEditing = inlineEdit?.rowId === employee.id && inlineEdit.fieldId === custom.id;
      if (isEditing) {
        return (
          <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
            {custom.dataType === "boolean" ? (
              <select className="h-7 rounded border bg-background px-1 text-[10px]" value={inlineEdit.value} onChange={(e) => setInlineEdit({ ...inlineEdit, value: e.target.value })}>
                <option value="">—</option>
                <option value="true">Yes</option>
                <option value="false">No</option>
              </select>
            ) : custom.dataType === "dropdown" ? (
              <select className="h-7 rounded border bg-background px-1 text-[10px]" value={inlineEdit.value} onChange={(e) => setInlineEdit({ ...inlineEdit, value: e.target.value })}>
                <option value="">—</option>
                {(custom.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            ) : (
              <input
                className="h-7 w-28 rounded border bg-background px-1 text-[10px]"
                type={custom.dataType === "number" ? "number" : custom.dataType === "date" ? "date" : "text"}
                value={inlineEdit.value}
                onChange={(e) => setInlineEdit({ ...inlineEdit, value: e.target.value })}
                onKeyDown={(e) => { if (e.key === "Enter") void saveInlineCustomValue(); if (e.key === "Escape") setInlineEdit(null); }}
                autoFocus
              />
            )}
            <Button size="xs" variant="outline" disabled={inlineSaving} onClick={() => void saveInlineCustomValue()}>{inlineSaving ? "…" : "Save"}</Button>
          </div>
        );
      }
      return (
        <button
          type="button"
          className="max-w-[180px] truncate text-left hover:underline"
          title={canWrite ? "Click to edit" : value}
          onClick={(e) => { e.stopPropagation(); if (canWrite) setInlineEdit({ rowId: employee.id, fieldId: custom.id, value }); }}
        >
          {valueOrDash(custom.dataType === "boolean" ? (value === "true" ? "Yes" : value === "false" ? "No" : "") : value)}
        </button>
      );
    }
    switch (key as SystemSortKey) {
      case "sno":
        return employee.sourceSno ?? "—";
      case "empId":
        return <span className="font-mono">{valueOrDash(employee.sourceEmployeeId)}</span>;
      case "name":
        return (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setSelected(employee.id);
              setDrawerOpen(true);
            }}
            className="flex items-center gap-2 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <AvatarChip name={employee.name} tint="#c8e7d3" size="sm" />
            <span className="min-w-0">
              <span className="block max-w-[190px] truncate text-[11.5px] font-semibold">
                {employee.name}
              </span>
              <span className="block max-w-[190px] truncate text-[9px] text-muted-foreground">
                {employee.employmentType} · {valueOrDash(employee.normalizedLocation ?? employee.location)}
              </span>
            </span>
          </button>
        );
      case "manager":
        return <span className="block max-w-[160px] truncate">{valueOrDash(managerOf(employee))}</span>;
      case "currentProject":
        return <span className="block max-w-[190px] truncate font-medium">{valueOrDash(currentProjectOf(employee))}</span>;
      case "role":
        return valueOrDash(employee.employmentCategory);
      case "email":
        return <span className="block max-w-[220px] truncate">{valueOrDash(employee.officialEmail ?? employee.email)}</span>;
      case "designation":
        return valueOrDash(employee.designation);
      case "workMode":
        return valueOrDash(employee.workMode);
      case "workLocation":
        return valueOrDash(workLocationOf(employee));
      case "startDate":
        return valueOrDash(employee.joinedOn);
      case "endDate":
        return valueOrDash(employee.employmentEndDate);
      case "sapStatus":
        return valueOrDash(employee.sapStatus);
      case "firstLwd":
        return valueOrDash(employee.firstLwd ?? employee.firstLwdRaw);
      case "secondLwd":
        return valueOrDash(employee.secondLwd ?? employee.secondLwdRaw);
      case "thirdLwd":
        return valueOrDash(employee.thirdLwd ?? employee.thirdLwdRaw);
      case "project1":
        return valueOrDash(slotOf(employee, 1));
      case "project2":
        return valueOrDash(slotOf(employee, 2));
      case "project3":
        return valueOrDash(slotOf(employee, 3));
      case "project4":
        return valueOrDash(slotOf(employee, 4));
      case "project5":
        return valueOrDash(slotOf(employee, 5));
      case "language":
        return valueOrDash(employee.language);
      case "opsComments":
        return <span className="block max-w-[240px] truncate" title={employee.opsComments ?? ""}>{valueOrDash(employee.opsComments)}</span>;
      default:
        return "—";
    }
  }

  async function loadPivotData() {
    try {
      const res = await apiFetch<{ data: Record<string, unknown> }>("/imports/employees/pivot");
      setPivotData(res.data);
    } catch {
      // workbook may not be present in deployed env; preview will include pivot when available
    }
  }

  const importRequestRef = React.useRef(0);
  const importFileInputRef = React.useRef<HTMLInputElement | null>(null);

  function resetImportSession(opts?: { keepFile?: boolean }) {
    importRequestRef.current += 1; // invalidate any in-flight preview/import response
    setImportPreview(null);
    setImportResultTab("added");
    setImporting(false);
    setCommitting(false);
    if (!opts?.keepFile) {
      setImportFile(null);
      if (importFileInputRef.current) importFileInputRef.current.value = "";
    }
  }

  function handleImportFileSelected(file: File | null) {
    // Every selection starts a fresh import session (new file, new preview, new batch).
    resetImportSession({ keepFile: true });
    setImportFile(file);
    // Reset DOM value so selecting the same file again triggers onChange and a fresh preview.
    if (importFileInputRef.current) importFileInputRef.current.value = "";
  }

  async function runHeadcountPreview() {
    if (!importFile) return;
    const requestId = ++importRequestRef.current;
    const fileBeingPreviewed = importFile;
    setImporting(true);
    setImportPreview(null);
    try {
      const fd = new FormData();
      fd.append("file", fileBeingPreviewed);
      const res = await apiFetch<{ data: Record<string, unknown> }>("/imports/employees/preview", { method: "POST", body: fd });
      // Ignore stale responses (user selected another file / reset session).
      if (requestId !== importRequestRef.current) return;
      setImportPreview(res.data);
      void loadLatestImport();
      toast.success("Preview ready", { description: `${(res.data.summary as Record<string, unknown> | undefined)?.totalRows ?? 0} rows validated. Review before committing.` });
    } catch (err: unknown) {
      if (requestId !== importRequestRef.current) return;
      toast.error("Preview failed", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      if (requestId === importRequestRef.current) setImporting(false);
    }
  }

  function exportImportDetails() {
    const insertedRows = (Array.isArray(importPreview?.insertedRows) ? importPreview.insertedRows : []) as Array<Record<string, unknown>>;
    const skippedRows = (Array.isArray(importPreview?.skippedRows) ? importPreview.skippedRows : []) as Array<Record<string, unknown>>;
    const conflicts = (Array.isArray(importPreview?.conflicts) ? importPreview.conflicts : []) as Array<Record<string, unknown>>;
    const sheets = [
      { name: "Added", rows: toImportDetailExportRows(insertedRows) },
      { name: "Skipped", rows: toImportDetailExportRows(skippedRows) },
      { name: "Conflicts", rows: toImportDetailExportRows(conflicts) },
    ].map((sheet) => ({ ...sheet, headers: [...IMPORT_DETAIL_HEADERS] }));

    if (sheets.every((sheet) => sheet.rows.length === 0)) {
      toast.error("Nothing to export", { description: "This import batch has no detail rows." });
      return;
    }

    const batchSuffix = importPreview?.batchId ? `-${String(importPreview.batchId).slice(0, 8)}` : "";
    const stamp = new Date().toISOString().slice(0, 10);
    const { filename, rowCount } = downloadXlsxWorkbook(
      sheets,
      `employee-import-details${batchSuffix}-${stamp}.xlsx`,
    );
    toast.success("Import details exported", {
      description: `${rowCount} row(s) written to ${filename}.`,
    });
  }

  async function commitHeadcountImport() {
    if (!importPreview?.batchId || committing) return;
    const summary = (importPreview.summary as Record<string, unknown> | undefined) ?? {};
    const reconciliation = (importPreview.reconciliation as Record<string, unknown> | undefined) ?? {};
    const conflictRows = Number(summary.conflictRows ?? reconciliation.conflictRows ?? 0);
    const validRows = Number(summary.validRows ?? reconciliation.validRows ?? 0);
    const errorRows = Number(summary.errorRows ?? reconciliation.errorRows ?? 0);
    const rowsReadyToImport = Number(summary.rowsReadyToImport ?? summary.insertCandidates ?? validRows);

    if (importPreview.committed === true) {
      toast.message("This import batch was already committed.");
      return;
    }
    if (rowsReadyToImport <= 0) {
      toast.error("No rows ready to import", { description: "Fix duplicate emails/errors in the source file, then run preview again." });
      return;
    }
    const requestId = importRequestRef.current;
    const batchId = String(importPreview.batchId);
    setCommitting(true);
    try {
      const fd = new FormData();
      fd.append("batchId", batchId);
      // No-overwrite policy: always skip conflicting existing rows and import only new valid rows.
      if (conflictRows > 0) fd.append("conflictResolution", "skip_conflicts");
      const res = await apiFetch<{ data: Record<string, unknown> }>("/imports/employees/commit", { method: "POST", body: fd });
      if (requestId !== importRequestRef.current) return; // stale (user started a new import session)
      const data = (res.data || {}) as Record<string, unknown>;
      const inserted = Number(data.inserted ?? 0);
      const updated = Number(data.updated ?? 0);
      const skipped = Number(data.skipped ?? 0);
      const conflicts = Array.isArray(data.conflicts) ? data.conflicts.length : 0;
      setImportPreview((prev) => ({ ...(prev || {}), ...(data || {}), committed: true }));
      const insertedCount = Number((data || {}).inserted ?? 0);
      setImportResultTab(insertedCount > 0 ? "added" : "skipped");
      void loadLatestImport();
      await refreshAll();
      toast.success("Import completed", {
        description: `Added ${inserted}, updated ${updated}, skipped ${skipped}, failed ${errorRows}. Conflicts handled: ${conflicts}.`,
      });
    } catch (err: unknown) {
      if (requestId !== importRequestRef.current) return;
      toast.error("Import failed", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      if (requestId === importRequestRef.current) setCommitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={`Workforce dump · ${formatNumber(model.allEmployees.length)} people`}
        title="Workforce Dump"
        description="All 23 columns from the December 2026 Dashboard_Template workbook. Search by EMP ID or name, filter the register, then open a profile for project history, LWDs and operational notes."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={resetFilters}>
              <Filter className="size-3.5" /> Reset scope
            </Button>
            {hasPermission("imports.write") ? (
              <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
                <FileUp className="size-3.5" /> Import
              </Button>
            ) : null}
            <Button variant="outline" size="sm" onClick={() => void downloadExport()} disabled={exporting}>
              <Download className="size-3.5" /> {exporting ? "Exporting…" : "Export Data"}
            </Button>
            {canWrite ? (
              <Button size="sm" onClick={openAdd}>
                <Plus className="size-3.5" /> Add Row
              </Button>
            ) : null}
            {canWrite ? (
              <Button variant="outline" size="sm" onClick={() => setAddColumnOpen(true)}>
                <Columns3 className="size-3.5" /> Add Column
              </Button>
            ) : null}
            {canDelete ? (
              <Button variant="outline" size="sm" className="border-danger/40 text-danger hover:bg-danger/10" onClick={() => setDeleteRowsOpen(true)} disabled={selectedRowIds.size === 0}>
                <Trash2 className="size-3.5" /> Delete Row{selectedRowIds.size ? ` (${selectedRowIds.size})` : ""}
              </Button>
            ) : null}
            {canWrite ? (
              <Button variant="outline" size="sm" className="border-danger/40 text-danger hover:bg-danger/10" onClick={() => setDeleteColumnOpen(true)} disabled={customFields.length === 0}>
                <Rows3 className="size-3.5" /> Delete Column
              </Button>
            ) : null}
            {canDelete ? (
              <Button variant="destructive" size="sm" onClick={() => { setRemoveText(""); setRemoveAcknowledge(false); setRemoveOpen(true); }}>
                <ShieldAlert className="size-3.5" /> Remove Data
              </Button>
            ) : null}
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-border/70 bg-card px-2.5 py-1 text-[10.5px] text-muted-foreground">
            {formatNumber(model.summary.totalWorkforce)} people ·{" "}
            {formatNumber(model.summary.fteHeadcount)} FTE
          </span>
          <span className="rounded-full border border-border/70 bg-card px-2.5 py-1 text-[10.5px] text-muted-foreground">
            {formatNumber(model.employees.length)} in current scope
          </span>
          <span className="rounded-full border border-success/30 bg-success/10 px-2.5 py-1 text-[10.5px] font-medium text-success">
            {formatNumber(counts.deployed)} with a current project
          </span>
        </div>
      </PageHeader>

      <section aria-label="Directory indicators" className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <KpiCard
          label="People in scope"
          value={formatNumber(model.employees.length)}
          hint={`${formatNumber(sorted.length)} match the directory filters`}
          icon={Users}
          tone="primary"
          meta={<Contact className="size-3.5 text-muted-foreground" />}
        />
        <KpiCard
          label="Import details"
          onClick={() => setImportDetailsOpen(true)}
          value={latestImportDetails ? formatNumber(latestImportDetails.totalRows) : "—"}
          hint={
            latestImportDetails
              ? `rows in ${latestImportDetails.fileName}`
              : "No document uploaded yet"
          }
          icon={FileUp}
          tone="info"
          meta={
            latestImportDetails ? (
              <span
                className="text-[9.5px] text-muted-foreground"
                title={`${latestImportDetails.fileName}${latestImportDetails.at ? ` · ${latestImportDetails.at}` : ""}`}
              >
                {latestImportDetails.meta}
              </span>
            ) : (
              <span className="text-[9.5px] text-muted-foreground">awaiting upload</span>
            )
          }
        />
        <KpiCard
          label="Contract colleagues"
          value={formatNumber(counts.contractors)}
          hint="freelancers and non-permanent roles"
          icon={UserRoundCheck}
          tone="info"
          meta={<span className="text-[9.5px] text-muted-foreground">employment type</span>}
        />
        <KpiCard
          label="Last Updated"
          value={
            <span
              className={cn(
                lastUpdateDisplay.isStale ? "text-danger" : "text-success",
                (lastUpdateDisplay.value === "No successful import recorded" || lastUpdateDisplay.value === "Unavailable") &&
                  "text-[1.05rem] leading-snug",
              )}
            >
              {lastUpdateDisplay.value}
            </span>
          }
          hint={
            <span
              className={lastUpdateDisplay.isStale ? "text-danger/90" : undefined}
              title={lastUpdateDisplay.hint}
            >
              {lastUpdateDisplay.hint}
            </span>
          }
          icon={Clock3}
          tone={lastUpdateDisplay.isStale ? "danger" : "success"}
          meta={
            lastUpdateDisplay.warning ? (
              <span className="text-[9.5px] font-semibold text-danger">
                {lastUpdateDisplay.warning}
              </span>
            ) : lastUpdateDisplay.user ? (
              <span className="text-[9.5px] text-muted-foreground" title={`Updated by ${lastUpdateDisplay.user}`}>
                Updated by: {lastUpdateDisplay.user}
              </span>
            ) : (
              <span className="text-[9.5px] text-muted-foreground">Last successful import</span>
            )
          }
        />
      </section>

      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border/60 px-3.5 py-3 sm:px-4">
          <div>
            <h2 className="font-heading text-[13px] font-semibold">People register</h2>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {sorted.length} of {model.employees.length} colleagues match · {selectedRowIds.size} selected · showing {visibleCount} of{" "}
              {allColumns.length} columns
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <SearchInput
              value={query}
              onChange={(value) => {
                setQuery(value);
                table.resetPage();
              }}
              placeholder="Search EMP ID or name…"
              label="Search employees by EMP ID or name"
            />
            <Select
              value={designation}
              onValueChange={(value) => {
                setDesignation(value ?? "all");
                table.resetPage();
              }}
            >
              <SelectTrigger size="sm" aria-label="Filter by designation" className="bg-card/60">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="all">All designations</SelectItem>
                {designations.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={role}
              onValueChange={(value) => {
                setRole(value ?? "all");
                table.resetPage();
              }}
            >
              <SelectTrigger size="sm" aria-label="Filter by role" className="bg-card/60">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="all">All roles</SelectItem>
                {roles.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={sapStatus}
              onValueChange={(value) => {
                setSapStatus(value ?? "all");
                table.resetPage();
              }}
            >
              <SelectTrigger size="sm" aria-label="Filter by SAP status" className="bg-card/60">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="all">All SAP statuses</SelectItem>
                {sapStatuses.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={workMode}
              onValueChange={(value) => {
                setWorkMode(value ?? "all");
                table.resetPage();
              }}
            >
              <SelectTrigger size="sm" aria-label="Filter by work mode" className="bg-card/60">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="all">All work modes</SelectItem>
                {workModes.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={location}
              onValueChange={(value) => {
                setLocation(value ?? "all");
                table.resetPage();
              }}
            >
              <SelectTrigger size="sm" aria-label="Filter by work location" className="bg-card/60">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="all">All locations</SelectItem>
                {locations.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={currentProject}
              onValueChange={(value) => {
                setCurrentProject(value ?? "all");
                table.resetPage();
              }}
            >
              <SelectTrigger size="sm" aria-label="Filter by current project" className="bg-card/60">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="all">All current projects</SelectItem>
                {currentProjects.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="outline" size="sm">
                    <Columns3 className="size-3.5" /> Columns
                  </Button>
                }
              />
              <DropdownMenuContent align="end" className="max-h-80 w-52 overflow-y-auto">
                <DropdownMenuLabel>Visible columns</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {allColumns.map((column) => (
                  <DropdownMenuCheckboxItem key={column.key} checked={mergedVisible[column.key] !== false} onCheckedChange={(checked) => toggleColumn(column.key, checked === true)}>
                    {column.label}{!("system" in column && column.system) ? <span className="ml-1 text-[9px] text-muted-foreground">(custom)</span> : null}
                  </DropdownMenuCheckboxItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => setVisible(Object.fromEntries(allColumns.map((c) => [c.key, true])))}>Show all columns</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              variant="ghost"
              size="xs"
              onClick={clearFilters}
              disabled={!hasLocalFilters}
              className="text-muted-foreground"
            >
              Clear
            </Button>

          </div>
        </div>

        {pageRows.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={SearchX}
              title="No colleagues match this view"
              description="Try a different EMP ID, name, designation, role, SAP status, work mode, location or current project, or clear the local filters."
            />
          </div>
        ) : (
          <>
            <Table className="min-w-[3200px] text-xs">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableCell className="w-10 pl-3">
                    <Checkbox
                      aria-label="Select all rows on page"
                      checked={pageRows.length > 0 && pageRows.every((r) => selectedRowIds.has(r.id))}
                      onCheckedChange={(checked) => {
                        setSelectedRowIds((prev) => {
                          const next = new Set(prev);
                          for (const r of pageRows) { if (checked) next.add(r.id); else next.delete(r.id); }
                          return next;
                        });
                      }}
                    />
                  </TableCell>
                  {visibleColumns.map((column) => (
                    <SortHeader
                      key={column.key}
                      column={column.key}
                      label={column.label}
                      active={table.sort.column === column.key}
                      direction={table.sort.direction}
                      onSort={table.onSort}
                      className={cn(
                        column.key === "name" && "sticky left-10 z-20 bg-card",
                        column.key === "opsComments" && "pr-4",
                      )}
                    />
                  ))}
                  {canWrite ? <TableCell className="w-20 pr-3 text-right text-[9px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">Actions</TableCell> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRows.map((employee) => (
                  <TableRow
                    key={employee.id}
                    className={cn("group cursor-pointer", selectedRowIds.has(employee.id) && "bg-primary/5")}
                    onClick={() => {
                      setSelected(employee.id);
                      setDrawerOpen(true);
                    }}
                  >
                    <TableCell className="w-10 pl-3" onClick={(e) => e.stopPropagation()}>
                      <Checkbox aria-label={`Select ${employee.name}`} checked={selectedRowIds.has(employee.id)} onCheckedChange={(checked) => toggleRowSelection(employee.id, checked === true)} />
                    </TableCell>
                    {visibleColumns.map((column) => (
                      <TableCell
                        key={column.key}
                        className={cn(
                          "py-2.5 align-top text-[9.5px] text-muted-foreground",
                          column.key === "name" && "sticky left-10 z-10 bg-card",
                          column.key === "opsComments" && "pr-4",
                        )}
                      >
                        {renderCell(employee, column.key)}
                      </TableCell>
                    ))}
                    {canWrite ? (
                      <TableCell className="pr-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <Button size="xs" variant="ghost" onClick={() => openEdit(employee)}>Edit</Button>
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="border-t border-border/60">
              <Pagination
                page={safePage}
                pageSize={table.pageSize}
                total={sorted.length}
                onPageChange={table.setPage}
                onPageSizeChange={table.setPageSize}
                pageSizeOptions={[12, 24, 48, 96]}
              />
            </div>
          </>
        )}
      </Panel>

      <Dialog open={importOpen} onOpenChange={(o) => { setImportOpen(o); if (o) { void loadPivotData(); } if (!o) { resetImportSession(); } }}>
        <DialogContent className="max-w-5xl sm:max-w-5xl max-h-[calc(100dvh-2rem)] overflow-hidden flex flex-col gap-0 p-0">
          <DialogHeader className="px-5 pt-5 pb-3 border-b border-border/60 shrink-0">
            <DialogTitle>Import Workforce Dump</DialogTitle>
            <DialogDescription>
              Upload the workbook (<span className="font-medium text-foreground">Dashboard_Template</span> is the employee source; <span className="font-medium text-foreground">Mark_HC_Split</span> is used for project/headcount matching). Preview validates rows first; no records are committed until you click <span className="font-medium text-foreground">Import Data</span>.
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3 text-xs">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div className="space-y-1">
                <div className="font-medium text-foreground">1. Select workbook</div>
                <Input ref={importFileInputRef} type="file" accept=".xlsx,.xls,.csv" onChange={(e) => { handleImportFileSelected(e.target.files?.[0] ?? null); }} />
                <div className="flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">
                  <span>{importFile ? <>Selected: <span className="font-medium text-foreground">{importFile.name}</span></> : "No file selected. Choose an Excel/CSV file to begin."}</span>
                  {importFile ? (
                    <button type="button" className="font-medium text-primary hover:underline" onClick={() => resetImportSession()} disabled={importing || committing}>
                      Clear selection
                    </button>
                  ) : null}
                </div>
                <div className="text-[10px] text-muted-foreground">
                  Selecting a new file replaces the previous file and starts a fresh preview/import batch.
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => void runHeadcountPreview()} disabled={!importFile || importing || committing}>
                  {importing ? "Validating…" : importPreview ? "Re-run preview" : "Preview & validate"}
                </Button>
              </div>
            </div>

            {importPreview ? (() => {
              const summary = (importPreview.summary as Record<string, unknown> | undefined) ?? {};
              const reconciliation = (importPreview.reconciliation as Record<string, unknown> | undefined) ?? {};
              const totalRows = Number(summary.totalRows ?? reconciliation.totalRows ?? 0);
              const validRows = Number(summary.validRows ?? reconciliation.validRows ?? 0);
              const reviewRows = Number(summary.reviewRows ?? reconciliation.reviewRows ?? 0);
              const errorRows = Number(summary.errorRows ?? reconciliation.errorRows ?? 0);
              const conflictRows = Number(summary.conflictRows ?? reconciliation.conflictRows ?? 0);
              const duplicateEmailRows = Number(summary.duplicateEmailRows ?? summary.duplicateOfficialIdRows ?? 0);
              const rowsReadyToImport = Number(summary.rowsReadyToImport ?? summary.insertCandidates ?? validRows);
              const rowsSkippedOrNeedsCorrection = Number(summary.rowsSkippedOrNeedsCorrection ?? Math.max(0, totalRows - rowsReadyToImport));
              const duplicateEmailDetails = (Array.isArray(importPreview.duplicateEmailDetails) ? importPreview.duplicateEmailDetails : []) as Array<Record<string, unknown>>;
              const inserted = importPreview.inserted;
              const skipped = importPreview.skipped;
              const updated = importPreview.updated;
              const committed = importPreview.committed === true;
              const canImport = !!importPreview.batchId && !committing && !committed && rowsReadyToImport > 0;
              return (
                <div className="rounded-md border border-border/60 bg-muted/10 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-medium text-foreground">2. Review validation</div>
                    <div className="text-[10px] text-muted-foreground">{importPreview.batchId ? `Batch ${String(importPreview.batchId)}` : ""}</div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
                    {[
                      ["Total rows", totalRows],
                      ["Importable rows", validRows],
                      ["Blocking errors", errorRows],
                      ["Duplicate email IDs", duplicateEmailRows],
                      ["Warning rows", Number(summary.warningRows ?? reviewRows)],
                      ["Rows ready to import", rowsReadyToImport],
                      ["Rows skipped / correction", rowsSkippedOrNeedsCorrection],
                      ["Conflicts", conflictRows],
                    ].map(([k, v]) => (
                      <div key={String(k)} className="rounded border border-border/50 bg-background px-2 py-1.5">
                        <div className="text-[10px] text-muted-foreground">{String(k)}</div>
                        <div className="font-semibold">{String(v ?? "—")}</div>
                      </div>
                    ))}
                  </div>

                  {duplicateEmailDetails.length > 0 ? (
                    <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2.5 text-amber-950">
                      <div className="flex items-start gap-2">
                        <span className="mt-0.5 inline-flex size-5 items-center justify-center rounded-full bg-amber-100 text-amber-700 ring-1 ring-amber-300">
                          <AlertTriangle className="size-3.5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-[12px] font-semibold">Duplicate Email IDs Found</div>
                          <p className="mt-0.5 text-[11px] text-amber-900/90">
                            The following email IDs already exist in the employee database or are repeated in this upload. Please check before proceeding.
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <Button type="button" size="sm" variant="outline" className="h-7 border-amber-300 bg-white text-amber-900 hover:bg-amber-100" onClick={() => setDuplicateEmailDialogOpen(true)}>
                              Review Duplicates ({duplicateEmailDetails.length})
                            </Button>
                            <span className="text-[10px] text-amber-800">Duplicate rows are blocked from import; valid rows can still proceed.</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {errorRows > 0 ? (
                    <div className="rounded border border-danger/30 bg-danger/5 px-2 py-1.5 text-[11px] text-danger">
                      {errorRows} row(s) have blocking errors and cannot be imported. Valid rows can still be imported.
                    </div>
                  ) : null}
                  {reviewRows > 0 || conflictRows > 0 ? (
                    <div className="rounded border border-warning/30 bg-warning/5 px-2 py-1.5 text-[11px] text-warning">
                      {reviewRows > 0 ? `${reviewRows} row(s) have warnings/review flags (non-blocking). ` : ""}
                      {conflictRows > 0 ? `${conflictRows} conflict row(s) match existing employees by EMP ID/email. Existing records will not be overwritten; select conflict resolution to import only new valid rows.` : "Warnings do not block import of valid rows."}
                    </div>
                  ) : null}
                  {conflictRows > 0 ? (
                    <div className="rounded-md border border-warning/40 bg-warning/5 p-3 text-[11px]">
                      <div className="font-medium text-warning">Existing records detected (no overwrite)</div>
                      <p className="mt-1 text-muted-foreground">{conflictRows} row(s) match existing employees by EMP ID/email. These rows will be skipped automatically. Only genuinely new valid rows will be imported.</p>
                    </div>
                  ) : null}

                  {committed ? (
                    <div className="rounded border border-success/30 bg-success/5 px-3 py-2 text-[11px]">
                      <div className="font-medium text-success">Import completed</div>
                      <div className="mt-1 text-muted-foreground">
                        Added: <span className="font-medium text-foreground">{String(inserted ?? 0)}</span> · Updated: <span className="font-medium text-foreground">{String(updated ?? 0)}</span> · Skipped: <span className="font-medium text-foreground">{String(skipped ?? 0)}</span> · Failed/errors: <span className="font-medium text-foreground">{String(errorRows)}</span>
                      </div>
                    </div>
                  ) : null}

                  {/* expose canImport state via data attrs for footer logic by recomputing below; footer is outside this IIFE so we render footer inside modal below */}
                  <input type="hidden" data-can-import={canImport ? "1" : "0"} readOnly />
                </div>
              );
            })() : (
              <div className="rounded-md border border-dashed border-border/70 bg-muted/10 px-3 py-4 text-[11px] text-muted-foreground">
                Select a workbook and click <span className="font-medium text-foreground">Preview & validate</span>. The Import button will be enabled after a successful preview with valid rows.
              </div>
            )}
            {importPreview ? (
              <div className="space-y-2 rounded-lg border border-border/60 p-3">
                <div className="font-medium">Reconciliation report {importPreview.batchId ? `(Batch ${String(importPreview.batchId)})` : ""}</div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(() => {
                    const summary = importPreview.summary as Record<string, unknown> | undefined;
                    const reconciliation = importPreview.reconciliation as Record<string, unknown> | undefined;
                    return [
                      ["Total rows", summary?.totalRows ?? reconciliation?.totalRows],
                      ["Valid", summary?.validRows ?? reconciliation?.validRows],
                      ["Review", summary?.reviewRows ?? reconciliation?.reviewRows],
                      ["Errors", summary?.errorRows ?? reconciliation?.errorRows],
                      ["Insert candidates", reconciliation?.insertCandidates],
                      ["Update candidates", reconciliation?.updateCandidates],
                      ["Skipped candidates", reconciliation?.skippedCandidates],
                      ["Conflicts", reconciliation?.conflictRows ?? summary?.conflictRows],
                      ["Duplicate EMP ID", reconciliation?.duplicateEmpIdRows ?? summary?.duplicateEmpIdRows],
                      ["Added", importPreview.inserted],
                      ["Updated (legacy)", importPreview.updated],
                      ["Skipped", importPreview.skipped],
                    ] as [string, unknown][];
                  })().map(([k, v]) => (
                    <div key={String(k)} className="rounded border border-border/50 bg-muted/20 px-2 py-1.5">
                      <div className="text-[10px] text-muted-foreground">{k}</div>
                      <div className="font-semibold">{String(v ?? "—")}</div>
                    </div>
                  ))}
                </div>

                {importPreview.committed === true ? (() => {
                  const insertedRows = (Array.isArray(importPreview.insertedRows) ? importPreview.insertedRows : []) as Array<Record<string, unknown>>;
                  const skippedRows = (Array.isArray(importPreview.skippedRows) ? importPreview.skippedRows : []) as Array<Record<string, unknown>>;
                  const conflicts = (Array.isArray(importPreview.conflicts) ? importPreview.conflicts : []) as Array<Record<string, unknown>>;
                  const tabs = [
                    { key: "added" as const, label: `Added (${insertedRows.length})` },
                    { key: "skipped" as const, label: `Skipped (${skippedRows.length})` },
                    { key: "conflicts" as const, label: `Conflicts (${conflicts.length})` },
                  ];
                  const rows = importResultTab === "added" ? insertedRows : importResultTab === "skipped" ? skippedRows : conflicts;
                  return (
                    <div className="space-y-2 rounded-lg border border-border/60 bg-background p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-medium text-foreground">Import details</div>
                          <div className="text-[10px] text-muted-foreground">Review what was added/skipped. Existing records were not overwritten.</div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={exportImportDetails}
                            disabled={insertedRows.length + skippedRows.length + conflicts.length === 0}
                            title="Download import details as an Excel workbook"
                          >
                            <Download className="size-3.5" /> Export Excel
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => { setImportOpen(false); resetImportSession(); }}>Close</Button>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {tabs.map((t) => (
                          <button
                            key={t.key}
                            type="button"
                            onClick={() => setImportResultTab(t.key)}
                            className={["rounded-md border px-2.5 py-1 text-[10px] font-medium", importResultTab === t.key ? "border-primary/30 bg-primary/5 text-primary" : "border-border/60 text-muted-foreground hover:bg-muted/40"].join(" ")}
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>
                      <div className="max-h-64 overflow-auto rounded border border-border/50">
                        <table className="w-full text-[10px]">
                          <thead className="sticky top-0 bg-muted/30">
                            <tr>
                              {["Row","EMP ID","Name","Email","Project","Manager","Status/Reason"].map((h) => (
                                <th key={h} className="px-2 py-1.5 text-left font-medium text-muted-foreground">{h}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {rows.length === 0 ? (
                              <tr><td colSpan={7} className="px-2 py-4 text-center text-muted-foreground">No rows in this category.</td></tr>
                            ) : rows.map((r, idx) => (
                              <tr key={`${String(r.row ?? idx)}-${String(r.empId ?? r.email ?? idx)}`} className="border-t border-border/40">
                                <td className="px-2 py-1.5">{String(r.row ?? "—")}</td>
                                <td className="px-2 py-1.5">{String(r.empId ?? "—")}</td>
                                <td className="px-2 py-1.5">{String(r.name ?? "—")}</td>
                                <td className="px-2 py-1.5">{String(r.email ?? "—")}</td>
                                <td className="px-2 py-1.5">{String(r.currentProject ?? "—")}</td>
                                <td className="px-2 py-1.5">{String(r.manager ?? "—")}</td>
                                <td className="px-2 py-1.5">{String(r.reason ?? r.action ?? "—")}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })() : null}

                {(() => {
                  const mark = importPreview.markHcSplit as
                    | {
                        sheet?: string;
                        rows?: Array<Record<string, unknown>>;
                        queue_rows?: Array<Record<string, unknown>>;
                      }
                    | undefined;
                  const projectMatch = importPreview.projectMatch as
                    | {
                        projectRecordsInMarkHcSplit?: number;
                        employeeProjectRefs?: number;
                        matchedProjectRefs?: number;
                        unmatchedProjectRefs?: number;
                        unmatchedProjects?: Array<{ projectName?: string; employeeCount?: number }>;
                      }
                    | undefined;
                  const lob = importPreview.lobReconciliation as
                    | {
                        discrepancyCount?: number;
                        employeeTotal?: number;
                        workbookHcTotal?: number;
                        workbookAllocatedTotal?: number;
                        discrepancies?: Array<{
                          project?: string;
                          employeeCount?: number;
                          workbookHc?: number;
                          workbookAllocatedHc?: number;
                          status?: string;
                        }>;
                      }
                    | undefined;
                  const projectRows = mark?.rows ?? [];
                  const queueRows = mark?.queue_rows ?? [];
                  if (!mark && !lob && !projectMatch) return null;
                  const discrepancies = lob?.discrepancies ?? [];
                  const mismatchKeys = new Set(
                    discrepancies.map((item) => String(item.project ?? "").trim().toLowerCase()),
                  );
                  const fmt = (value: unknown) => {
                    if (value === null || value === undefined || value === "") return "—";
                    if (typeof value === "number") return String(value);
                    const text = String(value).trim();
                    if (!text || text === "-") return "—";
                    // render ISO-like timestamps as dates
                    const m = text.match(/^(\d{4}-\d{2}-\d{2})/);
                    return m ? m[1] : text;
                  };
                  return (
                    <div className="space-y-2 rounded border border-border/50 bg-muted/20 px-2 py-2 text-[10.5px]">
                      {projectMatch ? (
                        <div className="rounded border border-border/50 bg-background/60 px-2 py-2">
                          <div className="font-medium">Project matching validation (Dashboard_Template.Current Project → Mark_HC_Split.Project Name)</div>
                          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
                            <span>Mark_HC_Split project records: <span className="font-medium text-foreground">{String(projectMatch.projectRecordsInMarkHcSplit ?? 0)}</span></span>
                            <span>Employee project refs: <span className="font-medium text-foreground">{String(projectMatch.employeeProjectRefs ?? 0)}</span></span>
                            <span>Matched: <span className="font-medium text-success">{String(projectMatch.matchedProjectRefs ?? 0)}</span></span>
                            <span>Unmatched: <span className="font-medium text-warning">{String(projectMatch.unmatchedProjectRefs ?? 0)}</span></span>
                          </div>
                          {(projectMatch.unmatchedProjects?.length ?? 0) > 0 ? (
                            <div className="mt-1 text-muted-foreground">
                              Unmatched (showing “—” for project dates / flagged for review):{" "}
                              {projectMatch.unmatchedProjects!.slice(0, 8).map((p) => `${p.projectName} (${p.employeeCount})`).join(", ")}
                              {(projectMatch.unmatchedProjects!.length > 8) ? "…" : ""}
                            </div>
                          ) : (
                            <div className="mt-1 text-success">All employee Current Project values matched Mark_HC_Split project names.</div>
                          )}
                        </div>
                      ) : null}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-medium">Mark_HC_Split (from workbook)</span>
                          <span className="text-muted-foreground"> · same table used for LOB/project HC reconciliation</span>
                        </div>
                        {lob ? (
                          <div className="text-muted-foreground">
                            {String(lob.employeeTotal ?? "—")} employees vs {String(lob.workbookHcTotal ?? "—")} workbook HC / {String(lob.workbookAllocatedTotal ?? "—")} allocated · {String(lob.discrepancyCount ?? 0)} discrepancy(ies)
                          </div>
                        ) : null}
                      </div>

                      <div className="grid gap-2 lg:grid-cols-[minmax(0,1fr)_280px]">
                        <div className="overflow-auto rounded border border-border/40 bg-card/40">
                          <div className="border-b border-border/40 bg-muted/30 px-2 py-1 text-[10px] font-medium">
                            Project HC / dates / stage (Project Name block)
                          </div>
                          <table className="w-full min-w-[760px] text-[10px]">
                            <thead>
                              <tr className="bg-muted/20">
                                <th className="px-2 py-1 text-left font-medium">Project Name</th>
                                <th className="px-2 py-1 text-right font-medium">HC</th>
                                <th className="px-2 py-1 text-right font-medium">Allocated HC</th>
                                <th className="px-2 py-1 text-left font-medium">Start Date</th>
                                <th className="px-2 py-1 text-left font-medium">End Date</th>
                                <th className="px-2 py-1 text-left font-medium">Stage</th>
                                <th className="px-2 py-1 text-left font-medium">Comments</th>
                                <th className="px-2 py-1 text-left font-medium">Reconcile</th>
                              </tr>
                            </thead>
                            <tbody>
                              {projectRows.length === 0 ? (
                                <tr><td className="px-2 py-2 text-muted-foreground" colSpan={8}>No Mark_HC_Split rows found.</td></tr>
                              ) : projectRows.map((row, idx) => {
                                const name = String(row.project_name ?? row.queue_name ?? "");
                                const mismatch = mismatchKeys.has(name.trim().toLowerCase());
                                return (
                                  <tr key={`${name}-${idx}`} className={cn("border-t border-border/40", mismatch && "bg-warning/5")}>
                                    <td className="px-2 py-1 font-medium">{name || "—"}</td>
                                    <td className="px-2 py-1 text-right">{fmt(row.hc)}</td>
                                    <td className="px-2 py-1 text-right">{fmt(row.allocated_hc)}</td>
                                    <td className="px-2 py-1">{fmt(row.start_date)}</td>
                                    <td className="px-2 py-1">{fmt(row.end_date)}</td>
                                    <td className="px-2 py-1">{fmt(row.stage)}</td>
                                    <td className="max-w-[260px] truncate px-2 py-1" title={String(row.comments ?? "")}>{fmt(row.comments)}</td>
                                    <td className={cn("px-2 py-1", mismatch ? "text-warning" : "text-muted-foreground")}>{mismatch ? "Mismatch" : "—"}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>

                        <div className="overflow-auto rounded border border-border/40 bg-card/40">
                          <div className="border-b border-border/40 bg-muted/30 px-2 py-1 text-[10px] font-medium">
                            Queue / Allocated HC
                          </div>
                          <table className="w-full text-[10px]">
                            <thead>
                              <tr className="bg-muted/20">
                                <th className="px-2 py-1 text-left font-medium">Queue Name</th>
                                <th className="px-2 py-1 text-right font-medium">Allocated HC</th>
                              </tr>
                            </thead>
                            <tbody>
                              {queueRows.length === 0 ? (
                                <tr><td className="px-2 py-2 text-muted-foreground" colSpan={2}>No queue rows.</td></tr>
                              ) : queueRows.map((row, idx) => (
                                <tr key={`${String(row.queue_name)}-${idx}`} className="border-t border-border/40">
                                  <td className="px-2 py-1">{fmt(row.queue_name)}</td>
                                  <td className="px-2 py-1 text-right">{fmt(row.allocated_hc)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      {discrepancies.length > 0 ? (
                        <div className="text-[10px] text-warning">
                          Flagged discrepancies (admin review, source unchanged): {discrepancies.map((item) => `${String(item.project ?? "—")} (${String(item.employeeCount ?? 0)} employees vs ${String(item.workbookHc ?? "—")} HC)`).join("; ")}
                        </div>
                      ) : null}
                    </div>
                  );
                })()}
                {Array.isArray(importPreview.conflicts) && importPreview.conflicts.length > 0 ? (
                  <div className="text-[11px] text-warning">
                    Conflicts: {(importPreview.conflicts as unknown[]).length} (not silently merged).{" "}
                    {(importPreview.conflicts as Record<string, unknown>[]).slice(0,5).map((c)=>`${String(c.email)} row ${String(c.row)}`).join("; ")}
                  </div>
                ) : null}
                {Array.isArray(importPreview.missingHeaders) && importPreview.missingHeaders.length > 0 ? (
                  <div className="text-[11px] text-danger">Missing headers: {importPreview.missingHeaders.join(", ")}</div>
                ) : null}
                <div className="max-h-64 overflow-auto rounded border border-border/50">
                  <table className="w-full text-[10px]">
                    <thead><tr className="bg-muted/30"><th className="px-2 py-1 text-left">Row</th><th className="px-2 py-1 text-left">Status</th><th className="px-2 py-1 text-left">EMP ID</th><th className="px-2 py-1 text-left">Name</th><th className="px-2 py-1 text-left">Official Email</th><th className="px-2 py-1 text-left">Review/Errors</th></tr></thead>
                    <tbody>
                      {((importPreview.rows as Record<string, unknown>[] | undefined) ?? []).slice(0, 150).map((r: Record<string, unknown>) => {
                        const normalized = (r.normalized as Record<string, unknown> | undefined) ?? {};
                        const messages = [
                          ...((r.errors as Record<string, unknown>[] | undefined) || []),
                          ...((r.warnings as Record<string, unknown>[] | undefined) || []),
                        ].map((e) => String(e.message));
                        return (
                          <tr key={String(r.rowNumber)} className="border-t border-border/40">
                            <td className="px-2 py-1">{String(r.rowNumber)}</td>
                            <td className="px-2 py-1">{String(r.status)}</td>
                            <td className="px-2 py-1">{String(normalized.source_employee_id ?? "—")}</td>
                            <td className="px-2 py-1">{String(normalized.employee_name ?? "—")}</td>
                            <td className="px-2 py-1">{String(normalized.official_email ?? "—")}</td>
                            <td className="max-w-[360px] px-2 py-1">{messages.join(" | ") || "—"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
            {(() => {
              const pivot = (importPreview?.pivot ?? pivotData) as { headers?: string[]; rows?: Record<string, unknown>[] } | null | undefined;
              if (!pivot) return null;
              const headers = pivot.headers ?? [];
              const rows = pivot.rows ?? [];
              return (
              <div className="space-y-1 rounded-lg border border-border/60 p-3">
                <div className="font-medium">Pivot (reference only — never imported as employees)</div>
                <div className="max-h-56 overflow-auto rounded border border-border/50">
                  <table className="w-full text-[10px]">
                    <thead>
                      <tr className="bg-muted/30">
                        {headers.map((h: string, i: number) => (
                          <th key={`${h}-${i}`} className="px-2 py-1 text-left">{h || `Column ${i + 1}`}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.slice(0, 100).map((r: Record<string, unknown>, idx: number) => (
                        <tr key={idx} className="border-t border-border/40">
                          {headers.map((h: string, i: number) => (
                            <td key={`${h}-${i}`} className="px-2 py-1">{String(r?.[h] ?? "—")}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              );
            })()}
          </div>

          {(() => {
            const summary = (importPreview?.summary as Record<string, unknown> | undefined) ?? {};
            const reconciliation = (importPreview?.reconciliation as Record<string, unknown> | undefined) ?? {};
            const validRows = Number(summary.validRows ?? reconciliation.validRows ?? 0);
            const rowsReadyToImport = Number(summary.rowsReadyToImport ?? summary.insertCandidates ?? validRows);
            const errorRows = Number(summary.errorRows ?? reconciliation.errorRows ?? 0);
            const committed = importPreview?.committed === true;
            const canImport = !!importPreview?.batchId && !committing && !committed && rowsReadyToImport > 0;
            const disabledReason = !importPreview?.batchId
              ? "Preview required before import."
              : rowsReadyToImport <= 0
                ? (errorRows > 0 ? "No eligible rows to import (all rows have blocking errors/conflicts)." : "No eligible rows to import.")
                : null;
            return (
              <DialogFooter className="sticky bottom-0 z-10 mt-0 shrink-0 border-t bg-background/95 px-5 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/85">
                <div className="mr-auto text-[10.5px] text-muted-foreground">
                  {committed
                    ? "Import complete. You can close this dialog."
                    : canImport
                      ? `${rowsReadyToImport} row(s) ready to import.`
                      : disabledReason}
                </div>
                {!committed ? (
                  <Button variant="ghost" onClick={() => { resetImportSession({ keepFile: true }); }} disabled={committing || importing || !importPreview}>
                    Back
                  </Button>
                ) : null}
                <Button variant="outline" onClick={() => { setImportOpen(false); resetImportSession(); }} disabled={committing || importing}>
                  {committed ? "Close" : "Cancel"}
                </Button>
                {!committed ? (
                  <Button onClick={commitHeadcountImport} disabled={!canImport || importing} title={!canImport && disabledReason ? disabledReason : undefined}>
                    {committing ? "Importing…" : "Import Data"}
                  </Button>
                ) : null}
              </DialogFooter>
            );
          })()}
        </DialogContent>
      </Dialog>

      <Dialog open={duplicateEmailDialogOpen} onOpenChange={setDuplicateEmailDialogOpen}>
        <DialogContent className="max-w-3xl sm:max-w-3xl max-h-[calc(100dvh-2rem)] overflow-hidden flex flex-col gap-0 p-0">
          <DialogHeader className="px-5 pt-5 pb-3 border-b border-border/60 shrink-0">
            <DialogTitle className="flex items-center gap-2 text-amber-900">
              <span className="inline-flex size-7 items-center justify-center rounded-full bg-amber-100 text-amber-700 ring-1 ring-amber-300">
                <AlertTriangle className="size-4" />
              </span>
              Duplicate Email IDs Found
            </DialogTitle>
            <DialogDescription>
              The following email IDs already exist in the employee database or are repeated in this upload. Please check before proceeding.
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 min-h-0 overflow-auto px-5 py-4">
            {(() => {
              const details = (Array.isArray(importPreview?.duplicateEmailDetails) ? importPreview?.duplicateEmailDetails : []) as Array<Record<string, unknown>>;
              if (details.length === 0) {
                return <div className="rounded-md border border-border/60 bg-muted/20 px-3 py-6 text-center text-xs text-muted-foreground">No duplicate email IDs detected.</div>;
              }
              return (
                <div className="rounded-md border border-amber-200 overflow-hidden">
                  <div className="max-h-[50vh] overflow-auto">
                    <table className="w-full text-xs">
                      <thead className="sticky top-0 z-10 bg-amber-50">
                        <tr className="text-left text-[10px] font-semibold tracking-[0.06em] text-amber-900 uppercase">
                          {["Email ID", "Employee Name", "EMP ID", "Row", "Duplicate Source"].map((h) => (
                            <th key={h} className="border-b border-amber-200 px-3 py-2 whitespace-nowrap">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {details.map((d, idx) => {
                          const source = String(d.duplicateSource ?? "");
                          const isDb = source.toLowerCase().includes("database");
                          return (
                            <tr key={`${String(d.email ?? "")}-${String(d.rowNumber ?? "")}-${idx}`} className="border-t border-amber-100 bg-white">
                              <td className="px-3 py-2 font-medium text-foreground whitespace-nowrap">{String(d.email ?? "—")}</td>
                              <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{String(d.employeeName ?? "—")}</td>
                              <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{String(d.empId ?? "—")}</td>
                              <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{String(d.rowNumber ?? "—")}</td>
                              <td className="px-3 py-2 whitespace-nowrap">
                                <span className={isDb ? "inline-flex rounded-full border border-danger/25 bg-danger/5 px-2 py-0.5 text-[10px] font-medium text-danger" : "inline-flex rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800"}>
                                  {source || "—"}
                                </span>
                                {d.existingEmployeeCode ? (
                                  <div className="mt-1 text-[10px] text-muted-foreground">Existing: {String(d.existingEmployeeCode)}{d.existingEmployeeName ? ` (${String(d.existingEmployeeName)})` : ""}</div>
                                ) : null}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}
          </div>
          <DialogFooter className="px-5 py-3 border-t border-border/60 shrink-0">
            <div className="mr-auto text-[10px] text-muted-foreground">Correct the source file and re-run preview to clear duplicates.</div>
            <Button variant="outline" onClick={() => setDuplicateEmailDialogOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ImportDetailsDialog
        key={latestImport?.id ?? "none"}
        open={importDetailsOpen}
        onOpenChange={setImportDetailsOpen}
        batchId={latestImport?.id ?? null}
        fallbackFileName={latestImport?.fileName ?? null}
      />

      <Dialog open={addOpen} onOpenChange={(o) => { setAddOpen(o); if (!o) { setEditingId(null); } }}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingId ? "Edit employee" : "Add employee row"}</DialogTitle>
            <DialogDescription>Saved directly to the database. Mandatory fields: Name and Email. EMP ID / email must be unique.</DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={submitEmployee}>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs"><span className="font-medium">Name *</span><Input value={form.name} onChange={(e)=>setForm({...form, name:e.target.value})} required /></label>
              <label className="space-y-1 text-xs"><span className="font-medium">Official Email ID *</span><Input type="email" value={form.email} onChange={(e)=>setForm({...form, email:e.target.value, officialEmail:e.target.value})} required /></label>
              <label className="space-y-1 text-xs"><span className="font-medium">EMP ID</span><Input value={form.sourceEmployeeId} onChange={(e)=>setForm({...form, sourceEmployeeId:e.target.value})} placeholder="Unique employee ID" /></label>
              <label className="space-y-1 text-xs"><span className="font-medium">Manager</span><Input value={form.managerName} onChange={(e)=>setForm({...form, managerName:e.target.value})} /></label>
              <label className="space-y-1 text-xs"><span className="font-medium">Current Project</span><Input value={form.currentProject} onChange={(e)=>setForm({...form, currentProject:e.target.value})} /></label>
              <label className="space-y-1 text-xs"><span className="font-medium">Role (employment category)</span><Input value={form.employmentCategory} onChange={(e)=>setForm({...form, employmentCategory:e.target.value})} placeholder="Permanent / Freelancer / etc." /></label>
              <label className="space-y-1 text-xs"><span className="font-medium">Designation</span><Input value={form.designation} onChange={(e)=>setForm({...form, designation:e.target.value})} /></label>
              <label className="space-y-1 text-xs"><span className="font-medium">Employment Type</span>
                <select className="h-9 w-full rounded-md border bg-background px-2 text-xs" value={form.employmentType} onChange={(e)=>setForm({...form, employmentType:e.target.value as EmployeeFormState["employmentType"]})}>
                  <option value="FTE">FTE</option><option value="Contract">Contract</option><option value="Other">Other</option>
                </select>
              </label>
              <label className="space-y-1 text-xs"><span className="font-medium">Work Mode</span><Input value={form.workMode} onChange={(e)=>setForm({...form, workMode:e.target.value})} placeholder="WFH / WFO / Hybrid" /></label>
              <label className="space-y-1 text-xs"><span className="font-medium">Work Location</span><Input value={form.workLocation} onChange={(e)=>setForm({...form, workLocation:e.target.value, location:e.target.value})} /></label>
              <label className="space-y-1 text-xs"><span className="font-medium">Start Date</span><Input type="date" value={form.joinedOn} onChange={(e)=>setForm({...form, joinedOn:e.target.value})} /></label>
              <label className="space-y-1 text-xs"><span className="font-medium">End Date</span><Input type="date" value={form.employmentEndDate} onChange={(e)=>setForm({...form, employmentEndDate:e.target.value})} /></label>
              <label className="space-y-1 text-xs"><span className="font-medium">SAP Status</span><Input value={form.sapStatus} onChange={(e)=>setForm({...form, sapStatus:e.target.value})} /></label>
              <label className="space-y-1 text-xs"><span className="font-medium">1st LWD</span><Input value={form.firstLwd} onChange={(e)=>setForm({...form, firstLwd:e.target.value})} placeholder="YYYY-MM-DD or -" /></label>
              <label className="space-y-1 text-xs"><span className="font-medium">2nd LWD</span><Input value={form.secondLwd} onChange={(e)=>setForm({...form, secondLwd:e.target.value})} placeholder="YYYY-MM-DD or -" /></label>
              <label className="space-y-1 text-xs"><span className="font-medium">3rd LWD</span><Input value={form.thirdLwd} onChange={(e)=>setForm({...form, thirdLwd:e.target.value})} placeholder="YYYY-MM-DD or -" /></label>
              <label className="space-y-1 text-xs"><span className="font-medium">Language</span><Input value={form.language} onChange={(e)=>setForm({...form, language:e.target.value})} /></label>
              <label className="space-y-1 text-xs sm:col-span-2"><span className="font-medium">Ops Comments</span><Input value={form.opsComments} onChange={(e)=>setForm({...form, opsComments:e.target.value})} /></label>
            </div>
            {customFields.length > 0 ? (
              <div className="space-y-2 rounded-lg border border-border/60 p-3">
                <div className="text-xs font-medium">Custom columns</div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {customFields.map((field) => (
                    <label key={field.id} className="space-y-1 text-xs">
                      <span className="font-medium">{field.label}</span>
                      {field.dataType === "boolean" ? (
                        <select className="h-9 w-full rounded-md border bg-background px-2 text-xs" value={form.customValues[field.id] ?? ""} onChange={(e)=>setForm({...form, customValues:{...form.customValues,[field.id]:e.target.value}})}>
                          <option value="">—</option><option value="true">Yes</option><option value="false">No</option>
                        </select>
                      ) : field.dataType === "dropdown" ? (
                        <select className="h-9 w-full rounded-md border bg-background px-2 text-xs" value={form.customValues[field.id] ?? ""} onChange={(e)=>setForm({...form, customValues:{...form.customValues,[field.id]:e.target.value}})}>
                          <option value="">—</option>{(field.options || []).map((o)=><option key={o} value={o}>{o}</option>)}
                        </select>
                      ) : (
                        <Input type={field.dataType === "number" ? "number" : field.dataType === "date" ? "date" : "text"} value={form.customValues[field.id] ?? ""} onChange={(e)=>setForm({...form, customValues:{...form.customValues,[field.id]:e.target.value}})} />
                      )}
                    </label>
                  ))}
                </div>
              </div>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={()=>setAddOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Saving…" : (editingId ? "Save changes" : "Add row")}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={addColumnOpen} onOpenChange={setAddColumnOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add custom column</DialogTitle>
            <DialogDescription>Creates a column definition in the database. The column appears for every employee row and persists across refreshes/deployments.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <label className="space-y-1 text-xs"><span className="font-medium">Column name</span><Input value={newColumnLabel} onChange={(e)=>setNewColumnLabel(e.target.value)} placeholder="e.g. Badge Number" /></label>
            <label className="space-y-1 text-xs"><span className="font-medium">Data type</span>
              <select className="h-9 w-full rounded-md border bg-background px-2 text-xs" value={newColumnType} onChange={(e)=>setNewColumnType(e.target.value as EmployeeCustomFieldDef["dataType"])}>
                <option value="text">Text</option><option value="number">Number</option><option value="date">Date</option><option value="boolean">Boolean</option><option value="dropdown">Dropdown</option>
              </select>
            </label>
            {newColumnType === "dropdown" ? (
              <label className="space-y-1 text-xs"><span className="font-medium">Options (comma-separated)</span><Input value={newColumnOptions} onChange={(e)=>setNewColumnOptions(e.target.value)} placeholder="Option A, Option B" /></label>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={()=>setAddColumnOpen(false)}>Cancel</Button>
            <Button onClick={() => void createCustomColumn()} disabled={addingColumn}>{addingColumn ? "Adding…" : "Add column"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteColumnOpen} onOpenChange={setDeleteColumnOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete custom column</DialogTitle>
            <DialogDescription className="text-danger">This permanently deletes the selected custom column definition and all employee values stored in it. System columns cannot be deleted.</DialogDescription>
          </DialogHeader>
          <label className="space-y-1 text-xs"><span className="font-medium">Custom column</span>
            <select className="h-9 w-full rounded-md border bg-background px-2 text-xs" value={deleteColumnId} onChange={(e)=>setDeleteColumnId(e.target.value)}>
              <option value="">Select a column…</option>
              {customFields.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
          </label>
          <DialogFooter>
            <Button variant="outline" onClick={()=>setDeleteColumnOpen(false)}>Cancel</Button>
            <Button variant="destructive" onClick={() => void deleteCustomColumn()} disabled={deletingColumn || !deleteColumnId}>{deletingColumn ? "Deleting…" : "Delete column permanently"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteRowsOpen} onOpenChange={setDeleteRowsOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete selected rows</DialogTitle>
            <DialogDescription className="text-danger">Permanently deletes {selectedRowIds.size} selected employee record(s) from PostgreSQL (hard delete). Related employee-owned records are removed safely; projects/users/audit logs are not deleted.</DialogDescription>
          </DialogHeader>
          <div className="rounded-md border border-danger/30 bg-danger/5 p-3 text-xs text-danger">
            This cannot be undone. The deleted rows will not appear in exports.
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={()=>setDeleteRowsOpen(false)}>Cancel</Button>
            <Button variant="destructive" onClick={() => void deleteSelectedRows()} disabled={deletingRows || selectedRowIds.size === 0}>{deletingRows ? "Deleting…" : `Delete ${selectedRowIds.size} row(s)`}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={removeOpen} onOpenChange={setRemoveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove all employee directory data</DialogTitle>
            <DialogDescription className="text-danger">This permanently deletes employee directory records from PostgreSQL. Table structure, column definitions, and custom column definitions are preserved. Projects, users, and audit logs are not deleted.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div className="rounded-md border border-danger/30 bg-danger/5 p-3 text-danger">
              <p className="font-semibold">Dangerous admin action</p>
              <p className="mt-1">The operation performs real SQL DELETEs inside a transaction. It is not a soft delete. After completion the directory will be empty but columns remain.</p>
            </div>
            <label className="flex items-start gap-2">
              <Checkbox checked={removeAcknowledge} onCheckedChange={(v)=>setRemoveAcknowledge(v === true)} />
              <span>I understand this permanently deletes employee data and cannot be undone.</span>
            </label>
            <label className="space-y-1">
              <span className="font-medium">Type REMOVE DATA to confirm</span>
              <Input value={removeText} onChange={(e)=>setRemoveText(e.target.value)} placeholder="REMOVE DATA" />
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={()=>setRemoveOpen(false)}>Cancel</Button>
            <Button variant="destructive" onClick={() => void removeAllData()} disabled={removing || !removeAcknowledge || removeText.trim().toUpperCase() !== "REMOVE DATA"}>{removing ? "Removing…" : "Permanently remove data"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <EmployeeDrawer
        employeeId={selected}
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
      />
    </div>
  );
}
