"use client";

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import {
  ArrowUpRight,
  BadgeCheck,
  BellRing,
  BriefcaseBusiness,
  Contact,
  Languages,
  Timer,
  Users,
  UserCheck,
  Download,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useDashboard } from "@/components/providers/dashboard-provider";
import { useAuth } from "@/components/providers/auth-provider";
import { apiFetch, apiFetchBlob } from "@/lib/api/client";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DASHBOARD_DATA_REFRESHED, notifyDashboardDataChanged } from "@/lib/data-events";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { PageHeader, Panel, SectionHeading } from "@/components/dashboard/page-header";
import { WorkforceDonut } from "@/components/charts/workforce-donut";
import { SearchInput, Pagination } from "@/components/dashboard/table-tools";
import { EmployeeDrawer } from "@/components/dashboard/employee-drawer";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { targetDesignationBreakdown } from "@/lib/calculations";
import { formatNumber, formatPercent } from "@/lib/utils/format";
import { downloadXlsxWorkbook } from "@/lib/export/xlsx";
import { cn } from "@/lib/utils";
import type { EmploymentType } from "@/types";


type ProjectHeadcountColumn = { id: string; key: string; label: string; dataType: "text" | "number" | "date" | "dropdown"; options: string[]; position: number };

export default function WorkforcePage() {
  const { model, projectsById, resetFilters, refresh, loading: dashboardLoading, error: dashboardError } = useDashboard();
  const { hasPermission, user, loading: authLoading } = useAuth();
  const canEditProjectHeadcount = hasPermission("projects.write");
  const [selectedEmployee, setSelectedEmployee] = React.useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [selectedEmploymentGroup, setSelectedEmploymentGroup] = React.useState<EmploymentType | null>(null);
  const [employmentGroupSearch, setEmploymentGroupSearch] = React.useState("");
  const [employmentGroupPage, setEmploymentGroupPage] = React.useState(1);
  const [employmentGroupExporting, setEmploymentGroupExporting] = React.useState(false);
  const EMPLOYMENT_GROUP_PAGE_SIZE = 25;

  // Employee list panel state
  const [statusPanelOpen, setStatusPanelOpen] = React.useState(false);

  // Notice KPI breakdown
  type NoticeRow = {
    sno: number;
    id: string;
    empId: string;
    name: string | null;
    managerName: string | null;
    currentProject: string | null;
    role: string | null;
    officialEmail: string | null;
    designation: string | null;
    workMode: string | null;
    workLocation: string | null;
    startDate: string | null;
    endDate: string | null;
    sapStatus: string | null;
    firstLwd: string | null;
    secondLwd: string | null;
    thirdLwd: string | null;
    project1: string | null;
    project2: string | null;
    project3: string | null;
    project4: string | null;
    project5: string | null;
    language: string | null;
    opsComments: string | null;
    daysRemaining?: number | null;
    noticeCategory?: 'critical' | 'warning' | 'normal' | null;
    criticalNotice?: boolean;
    warningNotice?: boolean;
    normalNotice?: boolean;
    noticeAlert?: boolean;
  };
  const [noticeOpen, setNoticeOpen] = React.useState(false);
  const [noticeLoading, setNoticeLoading] = React.useState(false);
  const [noticeRows, setNoticeRows] = React.useState<NoticeRow[]>([]);
  const [noticeTotal, setNoticeTotal] = React.useState(0);
  const [noticeWorkforceTotal, setNoticeWorkforceTotal] = React.useState(0);
  const [noticeCriticalCount, setNoticeCriticalCount] = React.useState(0);
  const [noticeWarningCount, setNoticeWarningCount] = React.useState(0);
  const [noticeNormalCount, setNoticeNormalCount] = React.useState(0);
  const [noticeCategoryFilter, setNoticeCategoryFilter] = React.useState<'all' | 'critical' | 'warning' | 'normal'>('all');
  const [noticeSearch, setNoticeSearch] = React.useState("");
  const [noticeManager, setNoticeManager] = React.useState("all");
  const [noticeProject, setNoticeProject] = React.useState("all");
  const [noticeDesignation, setNoticeDesignation] = React.useState("all");
  const [noticeWorkMode, setNoticeWorkMode] = React.useState("all");
  const [noticePage, setNoticePage] = React.useState(1);
  const [noticeExporting, setNoticeExporting] = React.useState(false);
  const noticePageSize = 25;
  const [statusSearch, setStatusSearch] = React.useState("");
  const [statusDesignation, setStatusDesignation] = React.useState<string>("all");
  const [statusEmploymentType, setStatusEmploymentType] = React.useState<string>("all");
  const [statusProjectId, setStatusProjectId] = React.useState<string>("all");
  const [statusSort, setStatusSort] = React.useState<string>("name_asc");
  const [statusPage, setStatusPage] = React.useState(1);
  const STATUS_PAGE_SIZE = 25;

  // Language breakdown state
  type LanguageBreakdownRow = { employeeCode?: string | null; employeeId: string | null; employeeName: string | null; english: string | null; multilingual: string | null; tech: string | null; designation?: string | null; projectName?: string | null; manager?: string | null; workMode?: string | null };
  const [languageOpen, setLanguageOpen] = React.useState(false);
  const [languageRows, setLanguageRows] = React.useState<LanguageBreakdownRow[]>([]);
  const [languageLoading, setLanguageLoading] = React.useState(false);
  const [languageError, setLanguageError] = React.useState<string | null>(null);
  const [languageSearch, setLanguageSearch] = React.useState("");
  const [languageCategory, setLanguageCategory] = React.useState<"all" | "english" | "multilingual" | "tech">("all");
  const [languageProject, setLanguageProject] = React.useState<string>("all");
  const [languageDesignation, setLanguageDesignation] = React.useState<string>("all");
  const [languageManager, setLanguageManager] = React.useState<string>("all");
  const [languageWorkMode, setLanguageWorkMode] = React.useState<string>("all");
  const [languagePage, setLanguagePage] = React.useState(1);
  const [languageTotalRows, setLanguageTotalRows] = React.useState(0);
  const [languageEmployeesWithInfo, setLanguageEmployeesWithInfo] = React.useState(0);
  const [languageExporting, setLanguageExporting] = React.useState(false);
  const [workforceExporting, setWorkforceExporting] = React.useState(false);
  const LANGUAGE_PAGE_SIZE = 25;

  const summary = model.summary;
  const languageCounts = React.useMemo(() => {
    const hasValue = (v: unknown) => {
      const t = String(v ?? "").trim().toLowerCase();
      return t !== "" && t !== "-" && t !== "n/a" && t !== "na" && t !== "none" && t !== "null";
    };
    const hasEnglish = (v: string) => /\b(english|en)\b/i.test(v);
    const hasMultiMarker = (v: string) => /[,/;|+]|\band\b|&|\b(multi\s*-?\s*lingual|bilingual|trilingual|polyglot)\b/i.test(v);
    const isTechValue = (v: string) => v.trim().toLowerCase() === "tech";
    const seen = new Set<string>();
    let total = 0;
    let english = 0;
    let multilingual = 0;
    let tech = 0;
    for (const e of model.employees) {
      const id = String(e.id || e.sourceEmployeeId || e.email || e.name || "");
      if (seen.has(id)) continue;
      seen.add(id);
      const language = hasValue(e.language) ? String(e.language).trim() : "";
      const techValRaw = hasValue((e as { techLanguage?: string | null }).techLanguage) ? String((e as { techLanguage?: string | null }).techLanguage).trim() : "";
      const techVal = techValRaw || (isTechValue(language) ? language : "");
      const isTech = Boolean(techVal);
      const isEnglish = Boolean(language && !isTechValue(language) && hasEnglish(language));
      const isMultilingual = Boolean(language && !isTechValue(language) && (hasMultiMarker(language) || !hasEnglish(language)));
      if (isEnglish) english += 1;
      if (isMultilingual) multilingual += 1;
      if (isTech) tech += 1;
      if (isEnglish || isMultilingual || isTech) total += 1;
    }
    return { total, english, multilingual, tech };
  }, [model.employees]);
  const designationBreakdown = React.useMemo(() => targetDesignationBreakdown(model.employees), [model.employees]);

  // Employment-group employee list (e.g. Permanent Employees / FTE).
  // Reads the live dashboard model, so imports, edits and reassignments appear
  // without a manual refresh (provider polls every 10s and after every mutation).
  const isSupportStaffEmployee = React.useCallback((e: { lob?: string | null; currentProject?: string | null }) => {
    const name = String(e.lob ?? (e as { currentProject?: string | null }).currentProject ?? "").trim().toLowerCase();
    return name === "audit team" || name === "manager";
  }, []);

  const employmentGroupRows = React.useMemo(
    () => {
      if (!selectedEmploymentGroup) return [];
      if ((selectedEmploymentGroup as string) === "SupportStaff") {
        return model.employees.filter((e) => isSupportStaffEmployee(e));
      }
      // Delivery staff only (exclude project-based Support Staff to avoid double counting).
      return model.employees.filter((e) => e.employmentType === selectedEmploymentGroup && !isSupportStaffEmployee(e));
    },
    [model.employees, selectedEmploymentGroup, isSupportStaffEmployee],
  );
  const employmentGroupEmployees = React.useMemo(() => {
    const q = employmentGroupSearch.trim().toLowerCase();
    const rows = q
      ? employmentGroupRows.filter((e) =>
          [e.name, e.sourceEmployeeId, e.email, e.officialEmail]
            .map((value) => String(value ?? "").toLowerCase())
            .some((value) => value.includes(q)),
        )
      : employmentGroupRows;
    return [...rows].sort((a, b) => String(a.name ?? "").localeCompare(String(b.name ?? "")));
  }, [employmentGroupRows, employmentGroupSearch]);
  const employmentGroupPageCount = Math.max(1, Math.ceil(employmentGroupEmployees.length / EMPLOYMENT_GROUP_PAGE_SIZE));
  const employmentGroupSafePage = Math.min(employmentGroupPage, employmentGroupPageCount);
  const employmentGroupPageRows = React.useMemo(
    () => employmentGroupEmployees.slice(
      (employmentGroupSafePage - 1) * EMPLOYMENT_GROUP_PAGE_SIZE,
      employmentGroupSafePage * EMPLOYMENT_GROUP_PAGE_SIZE,
    ),
    [employmentGroupEmployees, employmentGroupSafePage],
  );
  const openEmploymentGroup = React.useCallback((group: EmploymentType) => {
    setEmploymentGroupSearch("");
    setEmploymentGroupPage(1);
    setSelectedEmploymentGroup(group);
    // Pull the freshest employee data as soon as the card is opened.
    void refresh({ silent: true });
  }, [refresh]);

  const employmentGroupTitle =
    selectedEmploymentGroup === "FTE" ? "Permanent Employees"
    : selectedEmploymentGroup === "Contract" ? "Freelancers"
    : (selectedEmploymentGroup as string) === "SupportStaff" ? "Support Staff"
    : selectedEmploymentGroup === "Other" ? "Other Workforce (Ongoing/Internship)"
    : "Employees";
  const employmentGroupFileSlug =
    selectedEmploymentGroup === "FTE" ? "permanent-employees"
    : selectedEmploymentGroup === "Contract" ? "freelancers"
    : (selectedEmploymentGroup as string) === "SupportStaff" ? "support-staff"
    : selectedEmploymentGroup === "Other" ? "other-workforce"
    : "employees";

  const exportEmploymentGroup = React.useCallback(async () => {
    const rows = employmentGroupEmployees;
    if (rows.length === 0) {
      toast.error("Nothing to export", { description: "There are no employees in this list." });
      return;
    }
    setEmploymentGroupExporting(true);
    try {
      const codes = rows.map((e) => String(e.id || "").trim()).filter(Boolean);
      const { blob, filename } = await apiFetchBlob(`/employees/export?ids=${encodeURIComponent(codes.join(","))}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename || `han-digital-${employmentGroupFileSlug}-${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
      toast.success("Export ready", { description: `${employmentGroupTitle} exported as Excel (${codes.length} record(s)).` });
    } catch (err: unknown) {
      toast.error("Export failed", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setEmploymentGroupExporting(false);
    }
  }, [employmentGroupEmployees, employmentGroupTitle, employmentGroupFileSlug]);

  type ProjectHeadcountRow = { id: string; sno: number; projectName: string; headCount: number | null; startDate: string | null; endDate: string | null; stage: string | null; actionNeeded: string | null; sourceSheet?: string | null; hasMetadata?: boolean; headcountSource?: string; duplicateAllocationCount?: number; projectNameNormalized?: string; customFields?: Record<string, string | null> };
  type ProjectHeadcountMetadataPatch = {
    projectName: string;
    projectNameNormalized: string;
    startDate?: string | null;
    endDate?: string | null;
    stage?: string | null;
    actionNeeded?: string | null;
  };
  type ProjectEmployeeBreakdownRow = { id: string; employeeId: string; employeeName: string; designation: string | null; workMode: string | null };
  const [phRows, setPhRows] = React.useState<ProjectHeadcountRow[]>([]);
  const [phColumns, setPhColumns] = React.useState<ProjectHeadcountColumn[]>([]);
  const [phImporting, setPhImporting] = React.useState(false);
  const [phSearch, setPhSearch] = React.useState("");
  const [phStage, setPhStage] = React.useState("all");
  const [phSort, setPhSort] = React.useState<{ key: "projectName" | "headCount" | "startDate" | "endDate" | "stage"; dir: "asc" | "desc" }>({ key: "projectName", dir: "asc" });
  const [phImportMsg, setPhImportMsg] = React.useState<string | null>(null);
  const [phEditing, setPhEditing] = React.useState(false);
  const [phSaving, setPhSaving] = React.useState(false);
  const [phExporting, setPhExporting] = React.useState(false);
  const [phExportingEmployees, setPhExportingEmployees] = React.useState(false);
  const [phDraft, setPhDraft] = React.useState<Record<string, Partial<ProjectHeadcountRow>>>({});
  const [phCustomDraft, setPhCustomDraft] = React.useState<Record<string, Record<string, string>>>({});
  const [phAddColOpen, setPhAddColOpen] = React.useState(false);
  const [phAddColName, setPhAddColName] = React.useState("");
  const [phAddColType, setPhAddColType] = React.useState<ProjectHeadcountColumn["dataType"]>("text");
  const [phAddColOptions, setPhAddColOptions] = React.useState("");
  const [phAddColSaving, setPhAddColSaving] = React.useState(false);
  const [phDeleteColOpen, setPhDeleteColOpen] = React.useState(false);
  const [phDeleteColId, setPhDeleteColId] = React.useState("");
  const [phDeleteColSaving, setPhDeleteColSaving] = React.useState(false);

  // Project employee breakdown modal (opened from the per-project expand arrow).
  const [pbOpen, setPbOpen] = React.useState(false);
  const [pbProject, setPbProject] = React.useState<{ id: string; name: string } | null>(null);
  const [pbEmployees, setPbEmployees] = React.useState<ProjectEmployeeBreakdownRow[]>([]);
  const [pbLoading, setPbLoading] = React.useState(false);
  const [pbError, setPbError] = React.useState<string | null>(null);
  const [pbExporting, setPbExporting] = React.useState(false);
  const [pbSearch, setPbSearch] = React.useState("");
  const [pbPage, setPbPage] = React.useState(1);
  const pbRequestRef = React.useRef(0);
  const PB_PAGE_SIZE = 10;

  const loadProjectEmployees = React.useCallback(async (target: { id: string; name: string }) => {
    const requestId = ++pbRequestRef.current;
    setPbLoading(true);
    setPbError(null);
    try {
      const params = new URLSearchParams({ projectName: target.name });
      const res = await apiFetch<{ data: { projectName?: string; totalEmployees?: number; employees?: ProjectEmployeeBreakdownRow[] } }>(
        `/workforce/projects/${encodeURIComponent(target.id)}/employees?${params.toString()}`,
      );
      if (requestId !== pbRequestRef.current) return;
      setPbEmployees(res.data.employees || []);
      const nextName = res.data.projectName || target.name;
      setPbProject((prev) => {
        if (!prev || prev.id !== target.id) return prev;
        return prev.name === nextName ? prev : { ...prev, name: nextName };
      });
    } catch (err: unknown) {
      if (requestId !== pbRequestRef.current) return;
      setPbEmployees([]);
      setPbError(err instanceof Error ? err.message : "Could not load employees for this project");
    } finally {
      if (requestId === pbRequestRef.current) setPbLoading(false);
    }
  }, []);

  const openProjectEmployees = React.useCallback((row: ProjectHeadcountRow) => {
    const target = { id: row.id, name: row.projectName };
    setPbProject(target);
    setPbEmployees([]);
    setPbError(null);
    setPbSearch("");
    setPbPage(1);
    setPbOpen(true);
    void loadProjectEmployees(target);
  }, [loadProjectEmployees]);

  const closeProjectEmployees = React.useCallback(() => {
    pbRequestRef.current += 1;
    setPbOpen(false);
    setPbProject(null);
    setPbEmployees([]);
    setPbError(null);
  }, []);

  // Keep the open breakdown in sync with employee imports/adds/edits/deletes.
  React.useEffect(() => {
    if (!pbOpen || !pbProject) return;
    const handler = () => { void loadProjectEmployees(pbProject); };
    window.addEventListener(DASHBOARD_DATA_REFRESHED, handler);
    return () => window.removeEventListener(DASHBOARD_DATA_REFRESHED, handler);
  }, [pbOpen, pbProject, loadProjectEmployees]);

  const pbFilteredEmployees = React.useMemo(() => {
    const q = pbSearch.trim().toLowerCase();
    if (!q) return pbEmployees;
    return pbEmployees.filter((e) => (e.employeeName || "").toLowerCase().includes(q));
  }, [pbEmployees, pbSearch]);
  const pbPageCount = Math.max(1, Math.ceil(pbFilteredEmployees.length / PB_PAGE_SIZE));
  const pbSafePage = Math.min(pbPage, pbPageCount);
  const pbPageRows = React.useMemo(
    () => pbFilteredEmployees.slice((pbSafePage - 1) * PB_PAGE_SIZE, pbSafePage * PB_PAGE_SIZE),
    [pbFilteredEmployees, pbSafePage],
  );

  const loadProjectHeadcount = React.useCallback(async () => {
    if (authLoading || !user) return;
    try {
      const res = await apiFetch<{ data: { items: ProjectHeadcountRow[]; customColumns?: ProjectHeadcountColumn[]; headcountSource?: string } }>("/workforce/project-headcount");
      setPhRows(res.data.items || []);
      setPhColumns((res.data.customColumns || []) as ProjectHeadcountColumn[]);
    } catch {
      setPhRows([]);
      setPhColumns([]);
    }
  }, [authLoading, user]);

  React.useEffect(() => {
    if (authLoading || !user) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch<{ data: { items: ProjectHeadcountRow[]; customColumns?: ProjectHeadcountColumn[]; headcountSource?: string } }>("/workforce/project-headcount");
        if (!cancelled) {
          setPhRows(res.data.items || []);
          setPhColumns((res.data.customColumns || []) as ProjectHeadcountColumn[]);
        }
      } catch {
        if (!cancelled) { setPhRows([]); setPhColumns([]); }
      }
    })();
    return () => { cancelled = true; };
  }, [authLoading, user]);

  // Real-time sync: refresh project headcount whenever dashboard data refreshes
  // (employee import/add/edit/delete/status/assignment changes trigger dashboard refresh).
  React.useEffect(() => {
    const handler = () => { void loadProjectHeadcount(); };
    window.addEventListener(DASHBOARD_DATA_REFRESHED, handler);
    const onFocus = () => { if (document.visibilityState === "visible") void loadProjectHeadcount(); };
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener(DASHBOARD_DATA_REFRESHED, handler);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [loadProjectHeadcount]);

  const projectHeadcountRows = React.useMemo(() => {
    let rows = [...phRows];
    if (phSearch.trim()) {
      const q = phSearch.trim().toLowerCase();
      rows = rows.filter((r) => r.projectName.toLowerCase().includes(q));
    }
    if (phStage !== "all") rows = rows.filter((r) => (r.stage || "") === phStage);
    const dir = phSort.dir === "asc" ? 1 : -1;
    rows.sort((a, b) => {
      if (phSort.key === "headCount") return ((a.headCount ?? -1) - (b.headCount ?? -1)) * dir;
      if (phSort.key === "startDate") return String(a.startDate ?? "").localeCompare(String(b.startDate ?? "")) * dir;
      if (phSort.key === "endDate") return String(a.endDate ?? "").localeCompare(String(b.endDate ?? "")) * dir;
      if (phSort.key === "stage") return String(a.stage ?? "").localeCompare(String(b.stage ?? "")) * dir;
      return a.projectName.localeCompare(b.projectName) * dir;
    });
    return rows.map((r, idx) => ({ ...r, sno: idx + 1 }));
  }, [phRows, phSearch, phStage, phSort]);
  const projectHeadcountTotal = React.useMemo(() => phRows.reduce((sum, r) => sum + (r.headCount ?? 0), 0), [phRows]);
  const projectHeadcountStages = React.useMemo(() => Array.from(new Set(phRows.map((r) => (r.stage || "").trim()).filter(Boolean))).sort(), [phRows]);

  async function importProjectHeadcount(file: File) {
    setPhImporting(true);
    setPhImportMsg(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const preview = await apiFetch<{ data: { summary: { totalRows: number; validRows: number; errorRows: number; insertCandidates: number; updateCandidates: number; skippedRows: number }; mapping: Record<string,string>; errors?: Array<{message:string}> } }>("/workforce/project-headcount/import/preview", { method: "POST", body: fd });
      const s = preview.data.summary;
      const mapLines = Object.entries(preview.data.mapping || {}).map(([k,v]) => `${k}: ${v}`).join(" | ");
      const ok = window.confirm(`Import Headcount Details preview\n\nRows: ${s.totalRows} (valid ${s.validRows}, errors ${s.errorRows}, skipped ${s.skippedRows})\nInsert: ${s.insertCandidates}, Update: ${s.updateCandidates}\n\nMapping: ${mapLines}\n\nCommit this import? Existing projects are updated by name (no duplicates).`);
      if (!ok) return;
      const fd2 = new FormData(); fd2.append("file", file);
      const res = await apiFetch<{ data: { inserted: number; updated: number; skipped: number; totalHeadcount: number; totalProjects: number } }>("/workforce/project-headcount/import/commit", { method: "POST", body: fd2 });
      setPhImportMsg(`Imported: ${res.data.inserted} inserted, ${res.data.updated} updated, ${res.data.skipped} skipped. Project allocation HC total: ${res.data.totalHeadcount} (not unique workforce).`);
      toast.success("Project headcount imported", { description: `${res.data.inserted} inserted, ${res.data.updated} updated.` });
      await loadProjectHeadcount();
      // Propagate to every open view/tab immediately after the import commits.
      notifyDashboardDataChanged();
    } catch (err: unknown) {
      toast.error("Import failed", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setPhImporting(false);
    }
  }

  function updatePhDraft(id: string, patch: Partial<ProjectHeadcountRow>) {
    setPhDraft((prev) => ({ ...prev, [id]: { ...(prev[id] || {}), ...patch } }));
  }

  function updatePhCustomDraft(rowId: string, key: string, value: string) {
    setPhCustomDraft((prev) => ({
      ...prev,
      [rowId]: { ...(prev[rowId] || {}), [key]: value },
    }));
  }

  async function saveProjectHeadcountEdits() {
    const entries = Object.entries(phDraft);
    const customEntries = Object.entries(phCustomDraft).filter(([, v]) => Object.keys(v || {}).length > 0);
    if (entries.length === 0 && customEntries.length === 0) { setPhEditing(false); return; }

    for (const [id, patch] of entries) {
      const label = phRows.find((r) => r.id === id)?.projectName || "this project";
      for (const field of ["startDate", "endDate"] as const) {
        const value = patch[field];
        if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
          toast.error("Invalid date", { description: `${field} for ${label} must use YYYY-MM-DD.` });
          return;
        }
      }
      if (patch.stage && patch.stage.length > 120) {
        toast.error("Stage is too long", { description: `Stage for ${label} must be 120 characters or fewer.` });
        return;
      }
    }

    setPhSaving(true);
    try {
      // Metadata is upserted by normalized project name so employee-only projects
      // (which do not have a metadata row yet) behave the same as workbook rows.
      // Head Count is derived from Workforce Dump and is never sent here.
      const items: ProjectHeadcountMetadataPatch[] = [];
      for (const [id, patch] of entries) {
        const row = phRows.find((r) => r.id === id);
        if (!row) continue;
        const item: ProjectHeadcountMetadataPatch = {
          projectName: row.projectName,
          projectNameNormalized: row.projectNameNormalized || row.projectName,
        };
        if (patch.startDate !== undefined) item.startDate = patch.startDate || null;
        if (patch.endDate !== undefined) item.endDate = patch.endDate || null;
        if (patch.stage !== undefined) item.stage = patch.stage;
        if (patch.actionNeeded !== undefined) item.actionNeeded = patch.actionNeeded;
        if (Object.keys(item).length > 2) items.push(item);
      }
      if (items.length > 0) {
        await apiFetch("/workforce/project-headcount/metadata", {
          method: "PATCH",
          body: JSON.stringify({ items }),
        });
      }

      if (customEntries.length > 0) {
        const customItems = customEntries.map(([id, values]) => {
          const row = phRows.find((r) => r.id === id);
          return {
            projectName: row?.projectName || "",
            projectNameNormalized: row?.projectNameNormalized || undefined,
            values,
          };
        }).filter((it) => it.projectName || it.projectNameNormalized);
        if (customItems.length > 0) {
          await apiFetch("/workforce/project-headcount/custom-values", {
            method: "PATCH",
            body: JSON.stringify({ items: customItems }),
          });
        }
      }

      toast.success("Project headcount saved");
      setPhEditing(false);
      setPhDraft({});
      setPhCustomDraft({});
      await loadProjectHeadcount();
      notifyDashboardDataChanged();
    } catch (err: unknown) {
      toast.error("Save failed", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setPhSaving(false);
    }
  }


  async function addProjectHeadcountColumn() {
    const label = phAddColName.trim();
    if (!label) { toast.error("Column name is required"); return; }
    if (label.length > 120) { toast.error("Column name is too long"); return; }
    if (!/^[A-Za-z0-9][A-Za-z0-9 _/\-().#&%+]*$/.test(label)) { toast.error("Column name contains invalid characters"); return; }
    const norm = label.toLowerCase().replace(/\s+/g, " ").trim();
    const system = new Set(["s.no", "sno", "s no", "project name", "head count", "start date", "end date", "stage", "action needed"]);
    if (system.has(norm)) { toast.error("This column name is reserved"); return; }
    if (phColumns.some((c) => c.label.toLowerCase().replace(/\s+/g, " ").trim() === norm)) { toast.error("A column with this name already exists"); return; }
    const options = phAddColType === "dropdown"
      ? phAddColOptions.split(/\r?\n|,/).map((v) => v.trim()).filter(Boolean).filter((v, i, arr) => arr.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === i)
      : [];
    if (phAddColType === "dropdown" && options.length === 0) { toast.error("Add at least one dropdown option"); return; }
    setPhAddColSaving(true);
    try {
      await apiFetch("/workforce/project-headcount/columns", {
        method: "POST",
        body: JSON.stringify({ label, dataType: phAddColType, options }),
      });
      toast.success("Column added", { description: `"${label}" is now available in Project Headcount Overview.` });
      setPhAddColOpen(false);
      setPhAddColName("");
      setPhAddColType("text");
      setPhAddColOptions("");
      await loadProjectHeadcount();
      notifyDashboardDataChanged();
    } catch (err: unknown) {
      toast.error("Could not add column", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setPhAddColSaving(false);
    }
  }

  async function deleteProjectHeadcountColumn() {
    const col = phColumns.find((c) => c.id === phDeleteColId);
    if (!col) { toast.error("Select a column to delete"); return; }
    setPhDeleteColSaving(true);
    try {
      await apiFetch(`/workforce/project-headcount/columns/${encodeURIComponent(col.id)}`, { method: "DELETE" });
      toast.success("Column deleted", { description: `"${col.label}" and its saved values were removed.` });
      setPhDeleteColOpen(false);
      setPhDeleteColId("");
      setPhCustomDraft((prev) => {
        const next = { ...prev };
        for (const rowId of Object.keys(next)) {
          if (next[rowId] && col.key in next[rowId]) {
            const copy = { ...next[rowId] }; delete copy[col.key]; next[rowId] = copy;
          }
        }
        return next;
      });
      await loadProjectHeadcount();
      notifyDashboardDataChanged();
    } catch (err: unknown) {
      toast.error("Could not delete column", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setPhDeleteColSaving(false);
    }
  }

  async function exportProjectHeadcount() {
    setPhExporting(true);
    try {
      const { blob, filename } = await apiFetchBlob("/workforce/project-headcount/export");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename || `project-headcount-overview-${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("Export ready", { description: "All project headcount records exported." });
    } catch (err: unknown) {
      const status = (err as { status?: number } | null)?.status;
      const message = err instanceof Error ? err.message : String(err);
      if (status === 401) {
        toast.error("Authentication required", { description: "Your session expired. Please sign in again and retry the export." });
      } else {
        toast.error("Export failed", { description: message });
      }
    } finally {
      setPhExporting(false);
    }
  }

  async function exportProjectEmployeeData(target?: { name: string }) {
    const setBusy = target ? setPbExporting : setPhExportingEmployees;
    setBusy(true);
    try {
      const params = new URLSearchParams();
      if (target?.name) params.set("projectName", target.name);
      const path = `/workforce/project-employees/export${params.toString() ? `?${params.toString()}` : ""}`;
      const { blob, filename } = await apiFetchBlob(path);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename || `project-employee-breakdown-${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("Export ready", {
        description: target ? `Employee breakdown for ${target.name}.` : "All project-employee assignments exported.",
      });
    } catch (err: unknown) {
      const status = (err as { status?: number } | null)?.status;
      const message = err instanceof Error ? err.message : String(err);
      if (status === 401) {
        toast.error("Authentication required", { description: "Your session expired. Please sign in again and retry the export." });
      } else {
        toast.error("Export failed", { description: message });
      }
    } finally {
      setBusy(false);
    }
  }

  type DesignationAllocationRow = {
    employeeId: string;
    employeeUuid: string;
    employeeName: string;
    designation: string;
    projectName: string | null;
    projectStartDate: string | null;
    projectEndDate: string | null;
    manager: string | null;
    workMode: string | null;
    employmentStatus: string | null;
    multipleProjects: boolean;
    projectCount: number;
  };
  const [desigOpen, setDesigOpen] = React.useState(false);
  const [desigLoading, setDesigLoading] = React.useState(false);
  const [desigDesignation, setDesigDesignation] = React.useState<string | null>(null);
  const [desigRows, setDesigRows] = React.useState<DesignationAllocationRow[]>([]);
  const [desigSummary, setDesigSummary] = React.useState({ totalEmployees: 0, allocatedEmployees: 0, unallocatedEmployees: 0, multipleProjectEmployees: 0, distinctProjects: 0 });
  const [desigFilterOptions, setDesigFilterOptions] = React.useState<{projects:string[];managers:string[];workModes:string[]}>({projects:[],managers:[],workModes:[]});
  const [desigSearch, setDesigSearch] = React.useState("");
  const [desigProject, setDesigProject] = React.useState("all");
  const [desigManager, setDesigManager] = React.useState("all");
  const [desigWorkMode, setDesigWorkMode] = React.useState("all");
  const [desigStatus, setDesigStatus] = React.useState<"all"|"active"|"inactive">("all");
  const [desigPage, setDesigPage] = React.useState(1);
  const [desigTotalRows, setDesigTotalRows] = React.useState(0);
  const [desigExporting, setDesigExporting] = React.useState(false);
  const desigPageSize = 25;
  // Refs keep latest filter values so Apply/Clear work even before React commits state.
  const desigFiltersRef = React.useRef({ search: "", project: "all", manager: "all", workMode: "all", status: "all" as "all"|"active"|"inactive" });
  React.useEffect(() => {
    desigFiltersRef.current = { search: desigSearch, project: desigProject, manager: desigManager, workMode: desigWorkMode, status: desigStatus };
  }, [desigSearch, desigProject, desigManager, desigWorkMode, desigStatus]);

  const loadDesignationAllocations = React.useCallback(async (designation: string, opts?: {search?:string;project?:string;manager?:string;workMode?:string;status?:string;page?:number}) => {
    setDesigLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("designation", designation);
      const search = opts?.search ?? desigSearch;
      const project = opts?.project ?? desigProject;
      const manager = opts?.manager ?? desigManager;
      const workMode = opts?.workMode ?? desigWorkMode;
      const status = opts?.status ?? desigStatus;
      const page = opts?.page ?? desigPage;
      if (search.trim()) params.set("search", search.trim());
      if (project !== "all") { params.set("project", project); params.set("projectName", project); }
      if (manager !== "all") params.set("manager", manager);
      if (workMode !== "all") params.set("workMode", workMode);
      if (status !== "all") params.set("status", status);
      // respect Workforce/dashboard scope filters so counts/details match current scope
      if (model.filters.employmentType && model.filters.employmentType !== "all") params.set("employmentType", String(model.filters.employmentType));
      if (model.filters.projectId && model.filters.projectId !== "all") params.set("projectId", String(model.filters.projectId));
      if (model.filters.managerId && model.filters.managerId !== "all") params.set("managerId", String(model.filters.managerId));
      params.set("page", String(page));
      params.set("pageSize", String(desigPageSize));
      const res = await apiFetch<{ data: { rows: DesignationAllocationRow[]; summary: typeof desigSummary; filters: {projects:string[];managers:string[];workModes:string[]}; totalRows?: number; page?: number } }>(`/workforce/designation-allocations?${params.toString()}`);
      setDesigRows(res.data.rows || []);
      setDesigSummary(res.data.summary || { totalEmployees: 0, allocatedEmployees: 0, unallocatedEmployees: 0, multipleProjectEmployees: 0, distinctProjects: 0 });
      setDesigFilterOptions(res.data.filters || {projects:[],managers:[],workModes:[]});
      setDesigTotalRows(res.data.totalRows ?? (res.data.rows || []).length);
      setDesigPage(res.data.page ?? page);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      toast.error("Could not load designation allocation", { description: message });
      setDesigRows([]);
      setDesigTotalRows(0);
    } finally {
      setDesigLoading(false);
    }
  }, [desigManager, desigPage, desigProject, desigSearch, desigStatus, desigWorkMode, model.filters.employmentType, model.filters.managerId, model.filters.projectId]);

  async function exportDesignationAllocation() {
    if (!desigDesignation) return;
    setDesigExporting(true);
    try {
      const f = desigFiltersRef.current;
      const employeeCodes: string[] = [];
      const seen = new Set<string>();
      let page = 1;
      let totalRows = 0;
      while (true) {
        const params = new URLSearchParams();
        params.set("designation", desigDesignation);
        if (f.search.trim()) params.set("search", f.search.trim());
        if (f.project !== "all") { params.set("project", f.project); params.set("projectName", f.project); }
        if (f.manager !== "all") params.set("manager", f.manager);
        if (f.workMode !== "all") params.set("workMode", f.workMode);
        if (f.status !== "all") params.set("status", f.status);
        if (model.filters.employmentType && model.filters.employmentType !== "all") params.set("employmentType", String(model.filters.employmentType));
        if (model.filters.projectId && model.filters.projectId !== "all") params.set("projectId", String(model.filters.projectId));
        if (model.filters.managerId && model.filters.managerId !== "all") params.set("managerId", String(model.filters.managerId));
        params.set("page", String(page));
        params.set("pageSize", "200");
        const res = await apiFetch<{ data: { rows: DesignationAllocationRow[]; totalRows?: number } }>(`/workforce/designation-allocations?${params.toString()}`);
        const rows = res.data.rows || [];
        totalRows = res.data.totalRows ?? rows.length;
        for (const r of rows) {
          const code = String(r.employeeId || "").trim();
          if (code && !seen.has(code)) { seen.add(code); employeeCodes.push(code); }
        }
        if (page * 200 >= totalRows || rows.length === 0) break;
        page += 1;
      }

      if (employeeCodes.length === 0) {
        toast.error("Nothing to export", { description: "There are no employee records for the current filters." });
        return;
      }

      // Use the centralised employee-directory export (standard 23-column format).
      const { blob, filename } = await apiFetchBlob(`/employees/export?ids=${encodeURIComponent(employeeCodes.join(","))}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const safeName = desigDesignation.replace(/[^a-z0-9]+/gi, "-").toLowerCase().replace(/^-|-$/g, "") || "designation";
      a.download = filename || `designation-${safeName}-employee-export-${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
      toast.success("Export ready", { description: `${employeeCodes.length} employee(s) exported for ${desigDesignation}.` });
    } catch (err: unknown) {
      toast.error("Export failed", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setDesigExporting(false);
    }
  }

  async function openDesignationAllocation(designation: string) {
    const cleared = { search: "", project: "all", manager: "all", workMode: "all", status: "all" as const };
    setDesigDesignation(designation);
    setDesigOpen(true);
    setDesigSearch(""); setDesigProject("all"); setDesigManager("all"); setDesigWorkMode("all"); setDesigStatus("all"); setDesigPage(1);
    desigFiltersRef.current = cleared;
    await loadDesignationAllocations(designation, { ...cleared, page: 1 });
  }

  // Keep opened designation breakdown in sync with workforce scope/data refreshes (preserve active modal filters).
  React.useEffect(() => {
    if (!desigOpen || !desigDesignation) return;
    const t = window.setTimeout(() => {
      const f = desigFiltersRef.current;
      void loadDesignationAllocations(desigDesignation, { ...f, page: 1 });
      setDesigPage(1);
    }, 0);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model.asOf, model.filters.projectId, model.filters.managerId, model.filters.employmentType, model.filters.designation, model.filters.dateRange, desigOpen, desigDesignation]);


  const loadLanguageBreakdown = React.useCallback(async (opts?: { page?: number; search?: string; category?: "all" | "english" | "multilingual" | "tech"; project?: string; designation?: string; manager?: string; workMode?: string }) => {
    setLanguageLoading(true);
    setLanguageError(null);
    try {
      const params = new URLSearchParams();
      const project = opts?.project ?? languageProject;
      const designation = opts?.designation ?? languageDesignation;
      const manager = opts?.manager ?? languageManager;
      const workMode = opts?.workMode ?? languageWorkMode;
      const q = opts?.search ?? languageSearch;
      const page = opts?.page ?? languagePage;
      const category = opts?.category ?? languageCategory;
      params.set("dateRange", String(model.filters.dateRange || "all"));
      // modal filters narrow within (or default to) the current global dashboard scope
      params.set("projectId", project !== "all" ? project : String(model.filters.projectId || "all"));
      params.set("designation", designation !== "all" ? designation : String(model.filters.designation || "all"));
      params.set("managerId", manager !== "all" ? manager : String(model.filters.managerId || "all"));
      params.set("employmentType", String(model.filters.employmentType || "all"));
      params.set("search", String(model.filters.search || ""));
      if (q.trim()) params.set("q", q.trim());
      params.set("category", category);
      if (workMode !== "all") params.set("workMode", workMode);
      params.set("page", String(page));
      params.set("pageSize", String(LANGUAGE_PAGE_SIZE));
      const res = await apiFetch<{ data: { rows: LanguageBreakdownRow[]; totalRows: number; page: number; employeesWithLanguageInfo: number; totalScopedEmployees: number } }>(`/workforce/language-breakdown?${params.toString()}`);
      setLanguageRows(res.data.rows || []);
      setLanguageTotalRows(res.data.totalRows || 0);
      setLanguagePage(res.data.page || page);
      setLanguageEmployeesWithInfo(res.data.employeesWithLanguageInfo || 0);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      setLanguageError(message);
      setLanguageRows([]);
      setLanguageTotalRows(0);
    } finally {
      setLanguageLoading(false);
    }
  }, [LANGUAGE_PAGE_SIZE, languagePage, languageSearch, languageCategory, languageProject, languageDesignation, languageManager, languageWorkMode, model.filters.dateRange, model.filters.projectId, model.filters.designation, model.filters.managerId, model.filters.employmentType, model.filters.search]);

  const exportLanguageBreakdown = React.useCallback(async () => {
    setLanguageExporting(true);
    try {
      const params = new URLSearchParams();
      params.set("dateRange", String(model.filters.dateRange || "all"));
      params.set("projectId", languageProject !== "all" ? languageProject : String(model.filters.projectId || "all"));
      params.set("designation", languageDesignation !== "all" ? languageDesignation : String(model.filters.designation || "all"));
      params.set("managerId", languageManager !== "all" ? languageManager : String(model.filters.managerId || "all"));
      params.set("employmentType", String(model.filters.employmentType || "all"));
      params.set("search", String(model.filters.search || ""));
      if (languageSearch.trim()) params.set("q", languageSearch.trim());
      params.set("category", languageCategory);
      if (languageWorkMode !== "all") params.set("workMode", languageWorkMode);
      params.set("pageSize", "200");

      const employeeCodes: string[] = [];
      const seen = new Set<string>();
      let page = 1;
      let totalRows = 0;
      while (true) {
        params.set("page", String(page));
        const res = await apiFetch<{ data: { rows: LanguageBreakdownRow[]; totalRows: number } }>(`/workforce/language-breakdown?${params.toString()}`);
        const rows = res.data.rows || [];
        totalRows = res.data.totalRows || 0;
        for (const row of rows) {
          const code = String(row.employeeCode || row.employeeId || "").trim();
          if (code && !seen.has(code)) { seen.add(code); employeeCodes.push(code); }
        }
        if (employeeCodes.length >= totalRows || rows.length === 0) break;
        page += 1;
      }

      if (employeeCodes.length === 0) {
        toast.error("Nothing to export", { description: "There are no language records matching the current filters." });
        return;
      }

      const { blob, filename } = await apiFetchBlob(`/employees/export?ids=${encodeURIComponent(employeeCodes.join(","))}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const suffix = languageCategory === "all" ? "all" : languageCategory;
      a.download = filename || `language-breakdown-${suffix}-${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
      toast.success("Export ready", { description: `${employeeCodes.length} language record(s) exported as Excel.` });
    } catch (err: unknown) {
      toast.error("Export failed", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setLanguageExporting(false);
    }
  }, [languageCategory, languageSearch, languageProject, languageDesignation, languageManager, languageWorkMode, model.filters.dateRange, model.filters.projectId, model.filters.designation, model.filters.managerId, model.filters.employmentType, model.filters.search]);

  const openLanguageBreakdown = React.useCallback((category: "all" | "english" | "multilingual" | "tech" = "tech") => {
    setLanguageOpen(true);
    setLanguageSearch("");
    setLanguageCategory(category);
    setLanguageProject("all");
    setLanguageDesignation("all");
    setLanguageManager("all");
    setLanguageWorkMode("all");
    setLanguagePage(1);
    void refresh({ silent: true });
  }, [refresh]);

  React.useEffect(() => {
    if (!languageOpen) return;
    const t = window.setTimeout(() => {
      void loadLanguageBreakdown({ page: languagePage, search: languageSearch, category: languageCategory, project: languageProject, designation: languageDesignation, manager: languageManager, workMode: languageWorkMode });
    }, languageSearch ? 250 : 0);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [languageOpen, languagePage, languageSearch, languageCategory, languageProject, languageDesignation, languageManager, languageWorkMode, model.asOf, model.filters.dateRange, model.filters.projectId, model.filters.designation, model.filters.managerId, model.filters.employmentType, model.filters.search]);



  const searchParams = useSearchParams();
  const [noticeHighlightEmployeeId, setNoticeHighlightEmployeeId] = React.useState<string | null>(null);

  const openNoticePanel = React.useCallback(() => {
    setNoticeOpen(true);
    setNoticeHighlightEmployeeId(null);
    setNoticeSearch("");
    setNoticeManager("all");
    setNoticeProject("all");
    setNoticeDesignation("all");
    setNoticeWorkMode("all");
    setNoticeCategoryFilter("all");
    setNoticePage(1);
    void refresh({ silent: true });
  }, [refresh]);

  /* eslint-disable react-hooks/set-state-in-effect, react-hooks/exhaustive-deps -- open notice modal from alert deep-link */
  React.useEffect(() => {
    if (searchParams.get("notice") !== "1") return;
    const empId = searchParams.get("employeeId");
    setNoticeHighlightEmployeeId(empId);
    setNoticeSearch(empId || "");
    setNoticeManager("all");
    setNoticeProject("all");
    setNoticeDesignation("all");
    setNoticeWorkMode("all");
    setNoticeCategoryFilter("all");
    setNoticePage(1);
    setNoticeOpen(true);
    void refresh({ silent: true });
  }, [searchParams.get("notice"), searchParams.get("employeeId")]);
  /* eslint-enable react-hooks/set-state-in-effect, react-hooks/exhaustive-deps */

  React.useEffect(() => {
    if (!noticeOpen) return;
    const t = window.setTimeout(() => {
      void (async () => {
        setNoticeLoading(true);
        try {
          const params = new URLSearchParams();
          if (noticeSearch.trim()) params.set("search", noticeSearch.trim());
          // modal filters map to server filters
          if (noticeManager !== "all") params.set("managerName", noticeManager);
          if (noticeDesignation !== "all") params.set("designation", noticeDesignation);
          if (noticeProject !== "all") params.set("projectName", noticeProject);
          if (noticeWorkMode !== "all") params.set("workMode", noticeWorkMode);
          // preserve dashboard scope
          if (model.filters.employmentType && model.filters.employmentType !== "all") params.set("employmentType", String(model.filters.employmentType));
          if (model.filters.projectId && model.filters.projectId !== "all" && noticeProject === "all") params.set("projectId", String(model.filters.projectId));
          if (model.filters.managerId && model.filters.managerId !== "all" && noticeManager === "all") params.set("managerId", String(model.filters.managerId));
          if (model.filters.dateRange && model.filters.dateRange !== "all") params.set("dateRange", String(model.filters.dateRange));
          params.set("page", String(noticePage));
          params.set("pageSize", String(noticePageSize));
          const res = await apiFetch<{ data: { rows: NoticeRow[]; total: number; workforceTotal: number; page: number; criticalCount?: number; warningCount?: number; normalCount?: number; noticeAlertCount?: number } }>(`/workforce/notice-breakdown?${params.toString()}`);
          setNoticeRows(res.data.rows || []);
          setNoticeTotal(res.data.total || 0);
          setNoticeWorkforceTotal(res.data.workforceTotal || 0);
          setNoticeCriticalCount(res.data.criticalCount || 0);
          setNoticeWarningCount(res.data.warningCount || 0);
          setNoticeNormalCount(res.data.normalCount || 0);
        } catch (err) {
          toast.error("Failed to load notice breakdown", { description: err instanceof Error ? err.message : String(err) });
          setNoticeRows([]); setNoticeTotal(0);
        } finally {
          setNoticeLoading(false);
        }
      })();
    }, noticeSearch ? 250 : 0);
    return () => window.clearTimeout(t);
  }, [noticeOpen, noticePage, noticeSearch, noticeManager, noticeProject, noticeDesignation, noticeWorkMode, noticeCategoryFilter, model.asOf, model.filters.dateRange, model.filters.projectId, model.filters.designation, model.filters.managerId, model.filters.employmentType]);

  const openStatusPanel = React.useCallback(() => {
    setStatusPanelOpen(true);
    setStatusPage(1);
    setStatusSearch("");
    setStatusDesignation("all");
    setStatusEmploymentType("all");
    setStatusProjectId("all");
    setStatusSort("name_asc");
    // Pull the freshest workforce data as soon as the card is opened.
    void refresh({ silent: true });
  }, [refresh]);

  // Same live dashboard workforce scope that produces the KPI count. No separate
  // unfiltered query, so global filters and refreshes keep the KPI and list in lockstep.
  const statusEmployees = model.employees;

  const statusFilteredEmployees = React.useMemo(() => {
    const q = statusSearch.trim().toLowerCase();
    const rows = statusEmployees.filter((e) => {
      if (statusDesignation !== "all" && (e.designation || "") !== statusDesignation) return false;
      if (statusEmploymentType !== "all" && (e.employmentType || "") !== statusEmploymentType) return false;
      if (statusProjectId !== "all" && (e.currentProjectId || "") !== statusProjectId) return false;
      if (q && !(String(e.name || "").toLowerCase().includes(q) || String(e.email || "").toLowerCase().includes(q) || String(e.id || "").toLowerCase().includes(q) || String(e.officialEmail || "").toLowerCase().includes(q))) return false;
      return true;
    });
    const sorted = [...rows];
    if (statusSort === "name_desc") sorted.sort((a, b) => String(b.name || "").localeCompare(String(a.name || "")));
    else if (statusSort === "designation_asc") sorted.sort((a, b) => String(a.designation || "").localeCompare(String(b.designation || "")));
    else if (statusSort === "designation_desc") sorted.sort((a, b) => String(b.designation || "").localeCompare(String(a.designation || "")));
    else if (statusSort === "joinedOn_asc") sorted.sort((a, b) => String(a.joinedOn || "").localeCompare(String(b.joinedOn || "")));
    else if (statusSort === "joinedOn_desc") sorted.sort((a, b) => String(b.joinedOn || "").localeCompare(String(a.joinedOn || "")));
    else sorted.sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
    return sorted;
  }, [statusEmployees, statusSearch, statusDesignation, statusEmploymentType, statusProjectId, statusSort]);

  const statusPageCount = Math.max(1, Math.ceil(statusFilteredEmployees.length / STATUS_PAGE_SIZE));
  const statusSafePage = Math.min(statusPage, statusPageCount);
  const statusPageRows = React.useMemo(
    () => statusFilteredEmployees.slice((statusSafePage - 1) * STATUS_PAGE_SIZE, statusSafePage * STATUS_PAGE_SIZE),
    [statusFilteredEmployees, statusSafePage],
  );

  const available = model.employees.filter(
    (employee) => employee.allocationPercent === 0,
  );
  const totalAvailableHours = available.reduce(
    (acc, employee) => acc + employee.availableCapacityHours,
    0,
  );



  const kpiDisplayValue = (value: number | undefined) => {
    if (dashboardLoading) return "…";
    if (dashboardError) return "—";
    return formatNumber(value ?? 0);
  };
  const activeHint = dashboardLoading
    ? "Loading workforce data…"
    : dashboardError
      ? "Unable to load workforce data"
      : `${model.projects.length} projects in scope`;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="People & capacity"
        title="Workforce"
        description="Headcount, employment mix, designation capacity and every movement in the filtered programme. Click any person to open their profile and deployment history."
        actions={
          <>
            <Link
              href="/employees"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium hover:bg-muted"
            >
              <Contact className="size-3.5" /> Directory
            </Link>
            <Link
              href="/employees"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium hover:bg-muted"
            >
              Import
            </Link>
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              disabled={workforceExporting || model.employees.length === 0}
              onClick={() => {
                void (async () => {
                  if (model.employees.length === 0) {
                    toast.error("Nothing to export", { description: "The current filters return no employees." });
                    return;
                  }
                  setWorkforceExporting(true);
                  try {
                    const codes = model.employees.map((e) => String(e.id || "").trim()).filter(Boolean);
                    const { blob, filename } = await apiFetchBlob(`/employees/export?ids=${encodeURIComponent(codes.join(","))}`);
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = filename || `han-digital-workforce-${new Date().toISOString().slice(0, 10)}.xlsx`;
                    document.body.appendChild(a); a.click(); a.remove();
                    URL.revokeObjectURL(url);
                    toast.success("Export ready", { description: `${codes.length} employee(s) exported.` });
                  } catch (err: unknown) {
                    toast.error("Export failed", { description: err instanceof Error ? err.message : String(err) });
                  } finally {
                    setWorkforceExporting(false);
                  }
                })();
              }}
            >
              <Download aria-hidden className="size-3.5" />
              {workforceExporting ? "Exporting…" : "Export workforce"}
            </Button>
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-border/60 bg-card/55 px-3.5 py-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5">
            <span className="status-dot bg-success" />
            <span className="font-semibold">{summary.availableHeadcount}</span>
            <span className="text-muted-foreground">available for deployment</span>
          </span>
          <span className="hidden items-center gap-1.5 text-muted-foreground sm:inline-flex">
            <Timer className="size-3" /> {formatNumber(totalAvailableHours)}h available this week
          </span>
          <button
            type="button"
            onClick={resetFilters}
            className="ml-auto text-[10.5px] font-semibold text-primary hover:underline"
          >
            Reset scope
          </button>
        </div>
      </PageHeader>

      <section aria-label="Workforce indicators" className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-7">
        <KpiCard
          label="Total workforce"
          value={kpiDisplayValue(summary.totalWorkforce)}
          hint={dashboardLoading ? "Loading workforce data…" : dashboardError ? "Unable to load workforce data" : `${model.projects.length} projects in scope`}
          icon={Users}
          href="/employees"
          tone="primary"
          meta={<span className="text-[9.5px] text-muted-foreground">people</span>}
        />
        <KpiCard
          label="Permanent Employees"
          value={kpiDisplayValue(summary.fteHeadcount)}
          hint={dashboardLoading ? "Loading workforce data…" : dashboardError ? "Unable to load workforce data" : `${formatPercent(summary.fteHeadcount / Math.max(1, summary.totalWorkforce), 0)} of workforce · click to view list`}
          icon={BadgeCheck}
          onClick={() => openEmploymentGroup("FTE")}
          tone="success"
          meta={<span className="text-[9.5px] text-muted-foreground">core</span>}
        />
        <KpiCard
          label="Freelancers"
          value={kpiDisplayValue(summary.contractHeadcount)}
          hint={`${model.assumptions.contractFteFactor} FTE weighting · click to view list`}
          icon={BriefcaseBusiness}
          onClick={() => openEmploymentGroup("Contract")}
          tone="warning"
          meta={<span className="text-[9.5px] text-muted-foreground">flex</span>}
        />
        <KpiCard
          label="Support Staff"
          value={kpiDisplayValue((summary as { supportStaffHeadcount?: number }).supportStaffHeadcount ?? 0)}
          hint={dashboardLoading ? "Loading workforce data…" : dashboardError ? "Unable to load workforce data" : "Audit Team & Manager · click to view list"}
          icon={Users}
          onClick={() => openEmploymentGroup("SupportStaff" as EmploymentType)}
          tone="info"
          meta={<span className="text-[9.5px] text-muted-foreground">support</span>}
        />
        <KpiCard
          label="Active Employees"
          value={kpiDisplayValue(summary.totalWorkforce)}
          hint={activeHint}
          icon={UserCheck}
          tone="success"
          meta={<span className="text-[9.5px] font-semibold text-success">Active</span>}
          onClick={openStatusPanel}
          action={<span className="text-[9px] text-muted-foreground">Click to view</span>}
        />
        <KpiCard
          label="Notice"
          value={kpiDisplayValue((summary as { noticeHeadcount?: number }).noticeHeadcount ?? 0)}
          hint={dashboardLoading ? "Loading workforce data…" : dashboardError ? "Unable to load workforce data" : `${formatPercent(Number((summary as { noticePercent?: number }).noticePercent ?? 0), 0)} of workforce · Employees serving notice period`}
          icon={BellRing}
          onClick={() => void openNoticePanel()}
          tone="warning"
          meta={<span className="text-[9.5px] text-muted-foreground">serving notice</span>}
          action={<span className="text-[9px] text-muted-foreground">Click to view</span>}
        />
        <KpiCard
          label="Skills"
          value={kpiDisplayValue(languageCounts.total)}
          hint={dashboardLoading ? "Loading workforce data…" : dashboardError ? "Unable to load workforce data" : "Employees with language information · click to view breakdown"}
          icon={Languages}
          tone="neutral"
          meta={(
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9.5px] text-muted-foreground">
              <span>English <span className="font-semibold text-foreground/80">{formatNumber(languageCounts.english)}</span></span>
              <span>Multilingual <span className="font-semibold text-foreground/80">{formatNumber(languageCounts.multilingual)}</span></span>
              <span>Tech <span className="font-semibold text-foreground/80">{formatNumber(languageCounts.tech)}</span></span>
            </div>
          )}
          onClick={() => openLanguageBreakdown("all")}
          action={<span className="text-[9px] text-muted-foreground">Click to view</span>}
        />
      </section>

      <div className="grid gap-3 xl:grid-cols-12">
        <Panel className="flex flex-col p-4 xl:col-span-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-heading text-[13px] font-semibold tracking-[-0.01em] text-foreground">Employment mix</h2>
              <p className="mt-0.5 text-[11px] text-muted-foreground">FTE and freelancer composition for the current filter set.</p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-[9px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">Total filtered</p>
              <p className="metric-numeral text-[1.2rem] font-semibold leading-none text-foreground">{formatNumber(summary.totalWorkforce)}</p>
            </div>
          </div>

          <div className="mt-3">
            <WorkforceDonut summary={summary} />
          </div>

          <div className="mt-6 border-t border-border/50 pt-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-[9px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">Designation mix</p>
              <span className="text-[9px] text-muted-foreground">Click a designation to open full employee breakdown</span>
            </div>
            <div className="flex flex-col gap-1.5">
              {designationBreakdown.items.map((item) => {
                const active = desigDesignation === item.designation && desigOpen;
                return (
                  <button
                    key={item.designation}
                    type="button"
                    onClick={() => void openDesignationAllocation(item.designation)}
                    className={cn("w-full rounded-md border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", active ? "border-primary/40 bg-primary/5" : "border-border/40 bg-muted/10 hover:bg-muted/30")}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-3">
                        <p className="min-w-0 truncate text-[10px] font-medium text-foreground/85" title={item.designation}>{item.designation}</p>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="metric-numeral text-[13px] font-semibold leading-none text-foreground">{formatNumber(item.headcount)}</span>
                          <span className="w-8 text-right text-[9px] tabular-nums text-muted-foreground">{formatPercent(item.percent, 0)}</span>
                          <ArrowUpRight className="size-3 text-muted-foreground/70" aria-hidden="true" />
                        </div>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-primary/70" style={{ width: `${Math.max(item.percent > 0 ? 4 : 0, item.percent * 100)}%` }} />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </Panel>

        <Panel className="overflow-hidden xl:col-span-7">
          <div className="px-4 pt-4 pb-3">
            <SectionHeading
              title="Project Headcount Overview"
              description="Head count is derived from Workforce Dump (Current Project). Project metadata (dates/stage/action) is retained from the imported workbook. Allocation totals may overlap and are not unique workforce totals."
              action={
                <div className="flex flex-wrap items-center gap-2">
                  {canEditProjectHeadcount ? (
                    <label className="inline-flex cursor-pointer items-center">
                      <input
                        type="file"
                        accept=".xlsx,.xls"
                        className="hidden"
                        disabled={phImporting}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.currentTarget.value = "";
                          if (f) void importProjectHeadcount(f);
                        }}
                      />
                      <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-[10.5px] font-semibold hover:bg-muted">
                        {phImporting ? "Importing…" : "Import Project Metadata"}
                      </span>
                    </label>
                  ) : null}
                  {canEditProjectHeadcount ? (
                    <Button size="sm" variant="outline" onClick={() => { setPhAddColName(""); setPhAddColType("text"); setPhAddColOptions(""); setPhAddColOpen(true); }}>
                      Add Column
                    </Button>
                  ) : null}
                  {canEditProjectHeadcount ? (
                    <Button size="sm" variant="outline" onClick={() => { setPhDeleteColId(""); setPhDeleteColOpen(true); }} disabled={phColumns.length === 0} title={phColumns.length === 0 ? "No custom columns to delete" : "Delete a custom column"}>
                      Delete Column
                    </Button>
                  ) : null}
                  {canEditProjectHeadcount ? (
                    <Button size="sm" variant="outline" onClick={() => { setPhEditing((v) => { if (v) { setPhDraft({}); setPhCustomDraft({}); } return !v; }); }}>
                      {phEditing ? "Cancel Edit" : "Edit"}
                    </Button>
                  ) : null}
                  {phEditing && canEditProjectHeadcount ? <Button size="sm" onClick={() => void saveProjectHeadcountEdits()} disabled={phSaving}>{phSaving ? "Saving…" : "Save"}</Button> : null}
                  <Button size="sm" variant="outline" onClick={() => void exportProjectEmployeeData()} disabled={phExportingEmployees} title="Export all project-employee assignments as Excel">
                    <Download className="size-3.5" /> {phExportingEmployees ? "Exporting…" : "Export Employees"}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void exportProjectHeadcount()} disabled={phExporting}>{phExporting ? "Exporting…" : "Export Excel"}</Button>
                </div>
              }
            />
          </div>
          <div className="border-t border-border/60 px-4 py-4">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <input
                className="h-8 w-full max-w-[220px] rounded-md border border-input bg-transparent px-2 text-xs"
                placeholder="Search project name…"
                value={phSearch}
                onChange={(e) => setPhSearch(e.target.value)}
              />
              <select className="h-8 rounded-md border border-input bg-transparent px-2 text-xs" value={phStage} onChange={(e) => setPhStage(e.target.value)}>
                <option value="all">All stages</option>
                {projectHeadcountStages.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-muted-foreground">
                <span>Projects: <span className="font-semibold text-foreground">{phRows.length}</span></span>
                <span>Total HC (allocation): <span className="font-semibold text-foreground">{projectHeadcountTotal}</span></span>
                <span className="rounded bg-muted px-1.5 py-0.5 text-[9px] font-medium text-muted-foreground">Source: Workforce Dump</span>
              </div>
            </div>
            {phImportMsg ? <div className="mb-2 rounded-md bg-muted/30 px-2.5 py-2 text-[10.5px] text-muted-foreground">{phImportMsg}</div> : null}
            <div className="overflow-x-auto">
              {projectHeadcountRows.length === 0 ? (
                <div className="px-2 py-6 text-center text-sm text-muted-foreground">
                  {phRows.length === 0 ? "No project headcount records found. Import employee records with Current Project assignments (or import project metadata workbook) to populate this table." : "No projects match the current search/filter."}
                </div>
              ) : (
                <table className="w-full text-xs" style={{ minWidth: `${860 + phColumns.length * 170}px` }}>
                  <thead>
                    <tr className="border-y border-border/60 bg-muted/20 text-left text-[10px] uppercase tracking-wide text-muted-foreground">
                      <th className="px-3 py-2 w-14">S.No.</th>
                      <th className="px-3 py-2 cursor-pointer" onClick={() => setPhSort((s) => ({ key: "projectName", dir: s.key === "projectName" && s.dir === "asc" ? "desc" : "asc" }))}>Project Name</th>
                      <th className="px-3 py-2 text-right cursor-pointer" onClick={() => setPhSort((s) => ({ key: "headCount", dir: s.key === "headCount" && s.dir === "desc" ? "asc" : "desc" }))}>Head Count</th>
                      <th className="px-3 py-2 cursor-pointer" onClick={() => setPhSort((s) => ({ key: "startDate", dir: s.key === "startDate" && s.dir === "asc" ? "desc" : "asc" }))}>Start Date</th>
                      <th className="px-3 py-2 cursor-pointer" onClick={() => setPhSort((s) => ({ key: "endDate", dir: s.key === "endDate" && s.dir === "asc" ? "desc" : "asc" }))}>End Date</th>
                      <th className="px-3 py-2 cursor-pointer" onClick={() => setPhSort((s) => ({ key: "stage", dir: s.key === "stage" && s.dir === "asc" ? "desc" : "asc" }))}>Stage</th>
                      <th className="px-3 py-2">Action Needed</th>
                      {phColumns.map((col) => (
                        <th key={col.id} className="px-3 py-2 min-w-[150px]">{col.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {projectHeadcountRows.map((r) => {
                      const d = phDraft[r.id] || {};
                      const v = { ...r, ...d };
                      return (
                        <tr key={r.id} className="border-b border-border/40 align-top">
                          <td className="px-3 py-2 text-muted-foreground tabular-nums">{r.sno}</td>
                          <td className="px-3 py-2 font-medium text-foreground min-w-[180px]">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-2">
                                <span className="min-w-0 truncate" title={r.projectName}>{r.projectName}</span>
                                {r.duplicateAllocationCount ? <span className="shrink-0 rounded bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-medium text-amber-700" title="Employees in this project also appear in other project history slots">dup alloc: {r.duplicateAllocationCount}</span> : null}
                              </div>
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); openProjectEmployees(r); }}
                                className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground/60 transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                title={`View employees for ${r.projectName}`}
                                aria-label={`View employee breakdown for ${r.projectName}`}
                                aria-haspopup="dialog"
                                aria-expanded={pbOpen && pbProject?.id === r.id}
                              >
                                <ArrowUpRight className="size-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums min-w-[100px]" title="Derived from Workforce Dump (Current Project). Edit employee assignments to change.">
                            {(r.headCount ?? 0)}
                          </td>
                          <td className="px-3 py-2 text-muted-foreground min-w-[130px]">
                            {phEditing ? <input type="date" className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs" value={v.startDate ?? ""} onChange={(e) => updatePhDraft(r.id, { startDate: e.target.value || null })} /> : (r.startDate ?? "—")}
                          </td>
                          <td className="px-3 py-2 text-muted-foreground min-w-[130px]">
                            {phEditing ? <input type="date" className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs" value={v.endDate ?? ""} onChange={(e) => updatePhDraft(r.id, { endDate: e.target.value || null })} /> : (r.endDate ?? "—")}
                          </td>
                          <td className="px-3 py-2 text-muted-foreground min-w-[150px]">
                            {phEditing ? <input className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs" value={v.stage ?? ""} maxLength={120} onChange={(e) => updatePhDraft(r.id, { stage: e.target.value })} /> : (r.stage || "—")}
                          </td>
                          <td className="px-3 py-2 text-muted-foreground min-w-[260px]">
                            {phEditing ? <input className="h-8 w-full min-w-[240px] rounded-md border border-input bg-background px-2 text-xs" value={v.actionNeeded ?? ""} onChange={(e) => updatePhDraft(r.id, { actionNeeded: e.target.value })} /> : <span className="block whitespace-normal break-words" title={r.actionNeeded || ""}>{r.actionNeeded || "—"}</span>}
                          </td>
                          {phColumns.map((col) => {
                            const saved = r.customFields?.[col.key] ?? "";
                            const draftVal = phCustomDraft[r.id]?.[col.key];
                            const val = draftVal !== undefined ? draftVal : (saved ?? "");
                            if (phEditing && canEditProjectHeadcount) {
                              if (col.dataType === "dropdown") {
                                return (
                                  <td key={col.id} className="px-3 py-2 text-muted-foreground min-w-[150px]">
                                    <select className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs" value={val} onChange={(e) => updatePhCustomDraft(r.id, col.key, e.target.value)}>
                                      <option value="">—</option>
                                      {(col.options || []).map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                                    </select>
                                  </td>
                                );
                              }
                              return (
                                <td key={col.id} className="px-3 py-2 text-muted-foreground min-w-[150px]">
                                  <input
                                    type={col.dataType === "date" ? "date" : col.dataType === "number" ? "number" : "text"}
                                    step={col.dataType === "number" ? "any" : undefined}
                                    className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                                    value={val}
                                    onChange={(e) => updatePhCustomDraft(r.id, col.key, e.target.value)}
                                    placeholder={col.dataType === "number" ? "0" : ""}
                                  />
                                </td>
                              );
                            }
                            return <td key={col.id} className="px-3 py-2 text-muted-foreground min-w-[150px]">{val || "—"}</td>;
                          })}
                        </tr>
                      );
                    })}
                    <tr className="bg-muted/30 font-semibold">
                      <td className="px-3 py-2">—</td>
                      <td className="px-3 py-2">Total</td>
                      <td className="px-3 py-2 text-right tabular-nums">{projectHeadcountTotal}</td>
                      <td className="px-3 py-2">—</td>
                      <td className="px-3 py-2">—</td>
                      <td className="px-3 py-2">—</td>
                      <td className="px-3 py-2">—</td>
                      {phColumns.map((col) => <td key={col.id} className="px-3 py-2">—</td>)}
                    </tr>
                  </tbody>
                </table>
              )}
            </div>
            <p className="mt-2 text-[10px] text-muted-foreground">Head Count source: Workforce Dump (<span className="font-medium">Current Project / employees.lob</span>) — calculated from all non-deleted employee records, regardless of employment lifecycle. Project metadata (Start/End/Stage/Action Needed) is retained from imported workbook when available; missing values show “—”. “dup alloc” flags employees whose Project 1-5 history indicates multiple project associations. Totals are project-allocation counts and may overlap; unique workforce totals remain in KPI cards.</p>
          </div>
        </Panel>
      </div>

      <Dialog open={phAddColOpen} onOpenChange={(o) => { if (!phAddColSaving) { setPhAddColOpen(o); if (!o) { setPhAddColName(""); setPhAddColType("text"); setPhAddColOptions(""); } } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Add Column</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="ph-col-name" className="text-xs">Column name</Label>
              <Input id="ph-col-name" value={phAddColName} onChange={(e) => setPhAddColName(e.target.value)} placeholder="e.g. Project Manager" maxLength={120} />
              <p className="text-[10px] text-muted-foreground">Letters, numbers, spaces and common symbols (- _ / ( ) . # & % +). Must be unique.</p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Data type</Label>
              <Select value={phAddColType} onValueChange={(v) => setPhAddColType(v as ProjectHeadcountColumn["dataType"])}>
                <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="text">Text</SelectItem>
                  <SelectItem value="number">Number</SelectItem>
                  <SelectItem value="date">Date</SelectItem>
                  <SelectItem value="dropdown">Dropdown</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {phAddColType === "dropdown" ? (
              <div className="space-y-1.5">
                <Label htmlFor="ph-col-options" className="text-xs">Dropdown options</Label>
                <textarea id="ph-col-options" className="min-h-[96px] w-full rounded-md border border-input bg-background px-3 py-2 text-xs" value={phAddColOptions} onChange={(e) => setPhAddColOptions(e.target.value)} placeholder={"One option per line\nor comma-separated"} />
                <p className="text-[10px] text-muted-foreground">Users can only select these values for this column.</p>
              </div>
            ) : null}
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="outline" size="sm" onClick={() => setPhAddColOpen(false)} disabled={phAddColSaving}>Cancel</Button>
              <Button type="button" size="sm" onClick={() => void addProjectHeadcountColumn()} disabled={phAddColSaving}>{phAddColSaving ? "Adding…" : "Add Column"}</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={phDeleteColOpen} onOpenChange={(o) => { if (!phDeleteColSaving) { setPhDeleteColOpen(o); if (!o) setPhDeleteColId(""); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Delete Column</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">Select a custom column to delete. System columns (S.No, Project Name, Head Count, Start Date, End Date, Stage, Action Needed) cannot be deleted.</p>
            <div className="space-y-1.5">
              <Label className="text-xs">Custom column</Label>
              <Select value={phDeleteColId} onValueChange={(v) => setPhDeleteColId(v ?? "")}>
                <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Select a column" /></SelectTrigger>
                <SelectContent>
                  {phColumns.map((c) => <SelectItem key={c.id} value={c.id}>{c.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {phDeleteColId ? (
              <div className="rounded-md border border-destructive/20 bg-destructive/5 px-3 py-2 text-[11px] text-destructive">
                This will permanently remove <span className="font-semibold">{phColumns.find((c) => c.id === phDeleteColId)?.label}</span> and all saved values for that column across projects.
              </div>
            ) : null}
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="outline" size="sm" onClick={() => setPhDeleteColOpen(false)} disabled={phDeleteColSaving}>Cancel</Button>
              <Button type="button" variant="destructive" size="sm" onClick={() => void deleteProjectHeadcountColumn()} disabled={phDeleteColSaving || !phDeleteColId}>{phDeleteColSaving ? "Deleting…" : "Delete Column"}</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!selectedEmploymentGroup} onOpenChange={(o) => { if (!o) setSelectedEmploymentGroup(null); }}>
        <DialogContent className="max-w-[96vw] sm:max-w-[96vw] w-[96vw] h-[90vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="pr-8">
              {employmentGroupTitle}
            </DialogTitle>
            <p className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
                Live
              </span>
              <span>·</span>
              <span>{formatNumber(employmentGroupRows.length)} employee(s) · updates automatically</span>
            </p>
          </DialogHeader>
          <div className="flex flex-wrap items-center gap-2 pb-2">
            <SearchInput
              value={employmentGroupSearch}
              onChange={(value) => { setEmploymentGroupSearch(value); setEmploymentGroupPage(1); }}
              placeholder="Search name, EMP ID, email"
              label="Search employees"
              className="sm:w-72"
            />
            <span className="ml-auto text-[10.5px] text-muted-foreground">
              {employmentGroupSearch.trim()
                ? `${formatNumber(employmentGroupEmployees.length)} of ${formatNumber(employmentGroupRows.length)} employee(s)`
                : `${formatNumber(employmentGroupRows.length)} total`}
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={exportEmploymentGroup}
              disabled={employmentGroupExporting || employmentGroupEmployees.length === 0}
              title="Export this employee list as Excel"
            >
              <Download className="size-3.5" /> {employmentGroupExporting ? "Exporting…" : "Export Excel"}
            </Button>
          </div>
          <div className="flex-1 min-h-0 overflow-auto rounded border border-border/60">
            <table className="w-full min-w-[2200px] text-xs">
              <thead>
                <tr className="bg-muted/20">
                  {["S.No","EMP ID","Name","Manager","Current Project","Role","Official Email ID","Designation","Work Mode","Work Location","Start Date","End date","SAP Status","1st LWD","2nd LWD","3rd LWD","Project 1","Project 2","Project 3","Project 4","Project 5","Language","Ops Comments","ACTIONS"].map((h) => (
                    <th key={h} className="sticky top-0 z-10 bg-muted/20 px-3 py-2 text-left text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {employmentGroupPageRows.length === 0 ? (
                  <tr>
                    <td colSpan={24} className="px-3 py-10 text-center text-sm text-muted-foreground">
                      {employmentGroupSearch.trim() ? "No employees match your search." : "No employees in this group."}
                    </td>
                  </tr>
                ) : employmentGroupPageRows.map((e, idx) => {
                  const slot = (n: number) => e.projectHistory?.find((h) => h.slot === n)?.projectName || "—";
                  const cell = (v: unknown) => { const s = String(v ?? "").trim(); return s && s !== "-" ? s : "—"; };
                  return (
                  <tr key={e.id} className="cursor-pointer border-t border-border/40 hover:bg-muted/20" onClick={() => { setSelectedEmployee(e.id); setDrawerOpen(true); }}>
                    <td className="px-3 py-2 text-muted-foreground">{(employmentGroupSafePage - 1) * EMPLOYMENT_GROUP_PAGE_SIZE + idx + 1}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e.sourceEmployeeId || e.id)}</td>
                    <td className="px-3 py-2 font-medium text-foreground">{cell(e.name)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e.managerName)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e.lob || (e.currentProjectId ? projectsById.get(e.currentProjectId)?.name : ""))}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e.employmentCategory || e.employmentType)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e.officialEmail || e.email)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e.designation)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e.workMode)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e.normalizedLocation || e.location)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e.joinedOn)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e.employmentEndDate)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e.sapStatus)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e.firstLwd || e.firstLwdRaw)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e.secondLwd || e.secondLwdRaw)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e.thirdLwd || e.thirdLwdRaw)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{slot(1)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{slot(2)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{slot(3)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{slot(4)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{slot(5)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e.language)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e.opsComments)}</td>
                    <td className="px-3 py-2 text-muted-foreground">—</td>
                  </tr>
                );})}
              </tbody>
            </table>
          </div>
          <Pagination
            page={employmentGroupSafePage}
            pageSize={EMPLOYMENT_GROUP_PAGE_SIZE}
            total={employmentGroupEmployees.length}
            onPageChange={setEmploymentGroupPage}
          />
        </DialogContent>
      </Dialog>

      {/* Employee list panel */}
      <Dialog open={statusPanelOpen} onOpenChange={setStatusPanelOpen}>
        <DialogContent className="max-w-[96vw] sm:max-w-[96vw] w-[96vw] h-[90vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>Active Employees</DialogTitle>
          </DialogHeader>
          <div className="flex flex-wrap items-center gap-2 pb-3">
            <SearchInput value={statusSearch} onChange={(v) => { setStatusSearch(v); setStatusPage(1); }} placeholder="Search name, ID, email" label="Search employees" />
            <Select value={statusDesignation} onValueChange={(v) => { setStatusDesignation(v ?? "all"); setStatusPage(1); }}>
              <SelectTrigger className="h-8 w-44 text-xs"><SelectValue placeholder="Designation" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All designations</SelectItem>
                {Array.from(new Set(statusEmployees.map((e) => e.designation).filter(Boolean))).sort().map((d) => (
                  <SelectItem key={d} value={d}>{d}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={statusEmploymentType} onValueChange={(v) => { setStatusEmploymentType(v ?? "all"); setStatusPage(1); }}>
              <SelectTrigger className="h-8 w-40 text-xs"><SelectValue placeholder="Employment" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All types</SelectItem>
                <SelectItem value="FTE">FTE</SelectItem>
                <SelectItem value="Contract">Freelancers</SelectItem>
                <SelectItem value="SupportStaff">Support Staff</SelectItem>
                <SelectItem value="Other">Other</SelectItem>
              </SelectContent>
            </Select>
            <Select value={statusProjectId} onValueChange={(v) => { setStatusProjectId(v ?? "all"); setStatusPage(1); }}>
              <SelectTrigger className="h-8 w-48 text-xs"><SelectValue placeholder="Project/Client" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All projects</SelectItem>
                {model.projects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={statusSort} onValueChange={(v) => { setStatusSort(v ?? "name_asc"); setStatusPage(1); }}>
              <SelectTrigger className="h-8 w-44 text-xs"><SelectValue placeholder="Sort" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="name_asc">Name A–Z</SelectItem>
                <SelectItem value="name_desc">Name Z–A</SelectItem>
                <SelectItem value="designation_asc">Designation A–Z</SelectItem>
                <SelectItem value="designation_desc">Designation Z–A</SelectItem>
                <SelectItem value="joinedOn_asc">Joined oldest</SelectItem>
                <SelectItem value="joinedOn_desc">Joined newest</SelectItem>
              </SelectContent>
            </Select>
            <span className="ml-auto text-[10.5px] text-muted-foreground">
              {statusFilteredEmployees.length === statusEmployees.length
                ? `${formatNumber(statusEmployees.length)} total`
                : `${formatNumber(statusFilteredEmployees.length)} of ${formatNumber(statusEmployees.length)}`}
            </span>
            <button
              type="button"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium hover:bg-muted"
              onClick={() => {
                void (async () => {
                  if (statusFilteredEmployees.length === 0) {
                    toast.error("Nothing to export", { description: "There are no employees in this list." });
                    return;
                  }
                  try {
                    const codes = statusFilteredEmployees.map((e) => String(e.id || "").trim()).filter(Boolean);
                    const { blob, filename } = await apiFetchBlob(`/employees/export?ids=${encodeURIComponent(codes.join(","))}`);
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = filename || `han-digital-active-employees-${new Date().toISOString().slice(0, 10)}.xlsx`;
                    document.body.appendChild(a); a.click(); a.remove();
                    URL.revokeObjectURL(url);
                    toast.success("Export ready", { description: `${codes.length} employee(s) exported.` });
                  } catch (err: unknown) {
                    toast.error("Export failed", { description: err instanceof Error ? err.message : String(err) });
                  }
                })();
              }}
            >
              <Download className="size-3.5" /> Export Excel
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-auto rounded border border-border/60">
            {dashboardLoading ? (
              <div className="p-6 text-center text-[11px] text-muted-foreground">Loading…</div>
            ) : (
              <table className="w-full min-w-[2200px] text-xs">
                <thead>
                  <tr className="bg-muted/20">
                    {["S.No","EMP ID","Name","Manager","Current Project","Role","Official Email ID","Designation","Work Mode","Work Location","Start Date","End date","SAP Status","1st LWD","2nd LWD","3rd LWD","Project 1","Project 2","Project 3","Project 4","Project 5","Language","Ops Comments","ACTIONS"].map((h) => (
                      <th key={h} className="px-3 py-2 text-left text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {statusPageRows.length === 0 ? (
                    <tr><td colSpan={24} className="px-3 py-6 text-center text-muted-foreground">No employees found.</td></tr>
                  ) : statusPageRows.map((e, idx) => {
                    const slot = (n: number) => e.projectHistory?.find((h) => h.slot === n)?.projectName || "—";
                    const cell = (v: unknown) => { const s = String(v ?? "").trim(); return s && s !== "-" ? s : "—"; };
                    return (
                    <tr key={e.id} className="cursor-pointer border-t border-border/40 hover:bg-muted/20" onClick={() => { setSelectedEmployee(e.id); setDrawerOpen(true); }}>
                      <td className="px-3 py-2 text-muted-foreground">{(statusSafePage - 1) * STATUS_PAGE_SIZE + idx + 1}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e.sourceEmployeeId || e.id)}</td>
                      <td className="px-3 py-2 font-medium text-foreground">{cell(e.name)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e.managerName)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e.lob || (e.currentProjectId ? projectsById.get(e.currentProjectId)?.name : ""))}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e.employmentCategory)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e.officialEmail || e.email)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e.designation)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e.workMode)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e.normalizedLocation || e.location)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e.joinedOn)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e.employmentEndDate)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e.sapStatus)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e.firstLwd || e.firstLwdRaw)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e.secondLwd || e.secondLwdRaw)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e.thirdLwd || e.thirdLwdRaw)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{slot(1)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{slot(2)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{slot(3)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{slot(4)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{slot(5)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e.language)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e.opsComments)}</td>
                      <td className="px-3 py-2 text-muted-foreground">—</td>
                    </tr>
                  );})}
                </tbody>
              </table>
            )}
          </div>
          <div className="flex items-center justify-between pt-2 text-[11px] text-muted-foreground">
            <span>
              Showing {statusPageRows.length === 0 ? 0 : (statusSafePage - 1) * STATUS_PAGE_SIZE + 1}–{(statusSafePage - 1) * STATUS_PAGE_SIZE + statusPageRows.length} of {formatNumber(statusFilteredEmployees.length)}
              {statusFilteredEmployees.length === statusEmployees.length ? "" : ` (filtered from ${formatNumber(statusEmployees.length)})`}
            </span>
            <div className="flex items-center gap-2">
              <span>Page {statusSafePage} of {statusPageCount}</span>
              <button type="button" className="rounded border border-border px-2 py-1 disabled:opacity-50" disabled={statusSafePage<=1} onClick={()=>setStatusPage(p=>Math.max(1,p-1))}>Prev</button>
              <button type="button" className="rounded border border-border px-2 py-1 disabled:opacity-50" disabled={statusSafePage>=statusPageCount} onClick={()=>setStatusPage(p=>Math.min(statusPageCount,p+1))}>Next</button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={desigOpen} onOpenChange={(o) => { setDesigOpen(o); if (!o) setDesigDesignation(null); }}>
        <DialogContent className="max-w-[98vw] sm:max-w-[98vw] w-[min(98vw,1400px)] h-[92vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>{desigDesignation ? `${desigDesignation} — Employee Breakdown` : "Designation breakdown"}</DialogTitle>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {[
              ["Total employees", desigSummary.totalEmployees],
              ["Allocated to projects", desigSummary.allocatedEmployees],
              ["Without allocation", desigSummary.unallocatedEmployees],
              ["Multiple projects", desigSummary.multipleProjectEmployees],
              ["Distinct projects", desigSummary.distinctProjects],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2">
                <p className="text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">{label}</p>
                <p className="mt-1 metric-numeral text-lg font-semibold leading-none text-foreground">{formatNumber(Number(value))}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input className="h-8 w-full max-w-[240px] rounded-md border border-input bg-transparent px-2 text-xs" placeholder="Search name or employee ID…" value={desigSearch} onChange={(e) => { const v = e.target.value; setDesigSearch(v); setDesigPage(1); desigFiltersRef.current = { ...desigFiltersRef.current, search: v }; }} onKeyDown={(e) => { if (e.key === "Enter" && desigDesignation) { const v = e.currentTarget.value; desigFiltersRef.current = { ...desigFiltersRef.current, search: v }; setDesigPage(1); void loadDesignationAllocations(desigDesignation, { ...desigFiltersRef.current, page: 1 }); } }} />
            <select className="h-8 rounded-md border border-input bg-transparent px-2 text-xs" value={desigProject} onChange={(e) => { const v = e.target.value; const next = { ...desigFiltersRef.current, project: v }; setDesigProject(v); setDesigPage(1); desigFiltersRef.current = next; if (desigDesignation) void loadDesignationAllocations(desigDesignation, { ...next, page: 1 }); }}>
              <option value="all">All projects</option>
              {desigFilterOptions.projects.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <select className="h-8 rounded-md border border-input bg-transparent px-2 text-xs" value={desigManager} onChange={(e) => { const v = e.target.value; const next = { ...desigFiltersRef.current, manager: v }; setDesigManager(v); setDesigPage(1); desigFiltersRef.current = next; if (desigDesignation) void loadDesignationAllocations(desigDesignation, { ...next, page: 1 }); }}>
              <option value="all">All managers</option>
              {desigFilterOptions.managers.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
            <select className="h-8 rounded-md border border-input bg-transparent px-2 text-xs" value={desigWorkMode} onChange={(e) => { const v = e.target.value; const next = { ...desigFiltersRef.current, workMode: v }; setDesigWorkMode(v); setDesigPage(1); desigFiltersRef.current = next; if (desigDesignation) void loadDesignationAllocations(desigDesignation, { ...next, page: 1 }); }}>
              <option value="all">All work modes</option>
              {desigFilterOptions.workModes.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
            <select className="h-8 rounded-md border border-input bg-transparent px-2 text-xs" value={desigStatus} onChange={(e) => { const v = e.target.value as "all"|"active"|"inactive"; const next = { ...desigFiltersRef.current, status: v }; setDesigStatus(v); setDesigPage(1); desigFiltersRef.current = next; if (desigDesignation) void loadDesignationAllocations(desigDesignation, { ...next, page: 1 }); }}>
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
            <Button size="sm" variant="outline" disabled={!desigDesignation || desigLoading} onClick={() => { const f = { ...desigFiltersRef.current }; setDesigPage(1); if (desigDesignation) void loadDesignationAllocations(desigDesignation, { ...f, page: 1 }); }}>Apply</Button>
            <Button size="sm" variant="ghost" disabled={desigLoading} onClick={() => { const cleared = { search: "", project: "all", manager: "all", workMode: "all", status: "all" as const }; setDesigSearch(""); setDesigProject("all"); setDesigManager("all"); setDesigWorkMode("all"); setDesigStatus("all"); setDesigPage(1); desigFiltersRef.current = cleared; if (desigDesignation) void loadDesignationAllocations(desigDesignation,{...cleared,page:1}); }}>Clear</Button>
            <div className="ml-auto flex items-center gap-2">
              <span className="text-[10.5px] text-muted-foreground">{desigLoading ? "Loading…" : `${desigTotalRows} row(s) · ${desigSummary.totalEmployees} employee(s)`}</span>
              <Button size="sm" variant="outline" onClick={() => void exportDesignationAllocation()} disabled={desigExporting || desigLoading || !desigDesignation} title="Export designation breakdown as Excel">
                <Download className="size-3.5" /> {desigExporting ? "Exporting…" : "Export Excel"}
              </Button>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-auto rounded border border-border/60">
            <table className="w-full min-w-[2200px] text-xs">
              <thead>
                <tr className="bg-muted/20 text-left">
                  {["S.No","EMP ID","Name","Manager","Current Project","Role","Official Email ID","Designation","Work Mode","Work Location","Start Date","End date","SAP Status","1st LWD","2nd LWD","3rd LWD","Project 1","Project 2","Project 3","Project 4","Project 5","Language","Ops Comments","ACTIONS"].map((h) => (
                    <th key={h} className="sticky top-0 z-10 bg-muted/20 px-3 py-2 text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {desigLoading ? (
                  <tr><td colSpan={24} className="px-3 py-10 text-center text-sm text-muted-foreground">Loading employee breakdown…</td></tr>
                ) : desigRows.length === 0 ? (
                  <tr><td colSpan={24} className="px-3 py-10 text-center text-sm text-muted-foreground">No employees found for this designation in the current scope.</td></tr>
                ) : desigRows.map((r, idx) => {
                  const e = model.allEmployees.find((emp) => emp.id === r.employeeId) || model.employees.find((emp) => emp.id === r.employeeId);
                  const slot = (n: number) => e?.projectHistory?.find((h) => h.slot === n)?.projectName || "—";
                  const cell = (v: unknown) => {
                    const s = String(v ?? "").trim();
                    return s && s !== "-" ? s : "—";
                  };
                  return (
                    <tr key={`${r.employeeUuid}-${r.projectName ?? "none"}-${idx}`} className="border-t border-border/40 hover:bg-muted/20">
                      <td className="px-3 py-2 tabular-nums text-muted-foreground">{(desigPage - 1) * desigPageSize + idx + 1}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.sourceEmployeeId || r.employeeId)}</td>
                      <td className="px-3 py-2">
                        <button type="button" className="font-medium text-foreground underline-offset-2 hover:underline" onClick={() => { setSelectedEmployee(r.employeeId); setDrawerOpen(true); }}>
                          {cell(e?.name || r.employeeName)}
                        </button>
                        {r.multipleProjects ? <span className="ml-2 inline-flex rounded-full bg-warning/15 px-1.5 py-0.5 text-[9px] font-semibold text-warning">Multiple Projects ({r.projectCount})</span> : null}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.managerName || r.manager)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.lob || r.projectName)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.employmentCategory)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.officialEmail || e?.email)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.designation || r.designation)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.workMode || r.workMode)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.normalizedLocation || e?.location)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.joinedOn)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.employmentEndDate)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.sapStatus)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.firstLwd || e?.firstLwdRaw)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.secondLwd || e?.secondLwdRaw)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.thirdLwd || e?.thirdLwdRaw)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{slot(1)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{slot(2)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{slot(3)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{slot(4)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{slot(5)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.language)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.opsComments)}</td>
                      <td className="px-3 py-2 text-muted-foreground">—</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2 text-[10.5px] text-muted-foreground">
            <span>Page {desigPage} · {desigTotalRows} total row(s) · {desigSummary.totalEmployees} employee(s)</span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" disabled={desigLoading || desigPage <= 1} onClick={() => { const p = Math.max(1, desigPage - 1); const f = desigFiltersRef.current; setDesigPage(p); if (desigDesignation) void loadDesignationAllocations(desigDesignation, { ...f, page: p }); }}>Previous</Button>
              <Button size="sm" variant="outline" disabled={desigLoading || desigPage * desigPageSize >= desigTotalRows} onClick={() => { const p = desigPage + 1; const f = desigFiltersRef.current; setDesigPage(p); if (desigDesignation) void loadDesignationAllocations(desigDesignation, { ...f, page: p }); }}>Next</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={pbOpen} onOpenChange={(o) => { if (o) setPbOpen(true); else closeProjectEmployees(); }}>
        <DialogContent className="flex max-h-[90vh] w-[min(96vw,780px)] max-w-[96vw] flex-col sm:max-w-[780px]">
          <DialogHeader>
            <DialogTitle className="pr-8">{pbProject ? `${pbProject.name} — Employee Breakdown` : "Employee Breakdown"}</DialogTitle>
          </DialogHeader>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/20 px-3 py-2">
            <div>
              <p className="text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">Total employees</p>
              <p className="metric-numeral mt-1 text-lg font-semibold leading-none text-foreground">{formatNumber(pbEmployees.length)}</p>
            </div>
            <span className="rounded bg-background/60 px-2 py-1 text-[9.5px] text-muted-foreground">Current Project assignment</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SearchInput
              value={pbSearch}
              onChange={(value) => { setPbSearch(value); setPbPage(1); }}
              placeholder="Search employee name…"
              label="Search project employees by name"
              className="sm:w-64"
            />
            <div className="ml-auto flex items-center gap-2">
              <span className="text-[10.5px] text-muted-foreground">
                {pbLoading ? "Loading…" : `${pbFilteredEmployees.length} of ${pbEmployees.length} employee(s)`}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={pbExporting || pbLoading || !pbProject}
                title="Export this project's employees as Excel"
                onClick={() => { if (pbProject) void exportProjectEmployeeData({ name: pbProject.name }); }}
              >
                <Download className="size-3.5" /> {pbExporting ? "Exporting…" : "Export Employees"}
              </Button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-auto rounded border border-border/60">
            <table className="w-full min-w-[2200px] text-xs">
              <thead>
                <tr className="bg-muted/20 text-left">
                  {["S.No","EMP ID","Name","Manager","Current Project","Role","Official Email ID","Designation","Work Mode","Work Location","Start Date","End date","SAP Status","1st LWD","2nd LWD","3rd LWD","Project 1","Project 2","Project 3","Project 4","Project 5","Language","Ops Comments","ACTIONS"].map((h) => (
                    <th key={h} className="sticky top-0 z-10 bg-muted/20 px-3 py-2 text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pbLoading ? (
                  <tr><td colSpan={24} className="px-3 py-10 text-center text-sm text-muted-foreground">Loading employee breakdown…</td></tr>
                ) : pbError ? (
                  <tr>
                    <td colSpan={24} className="px-3 py-10 text-center text-sm text-muted-foreground">
                      {pbError}
                      {pbProject ? (
                        <button type="button" className="ml-2 cursor-pointer font-medium text-primary hover:underline" onClick={() => void loadProjectEmployees(pbProject)}>Retry</button>
                      ) : null}
                    </td>
                  </tr>
                ) : pbPageRows.length === 0 ? (
                  <tr>
                    <td colSpan={24} className="px-3 py-10 text-center text-sm text-muted-foreground">
                      {pbEmployees.length === 0 ? "No employees are currently assigned to this project." : "No employees match your search."}
                    </td>
                  </tr>
                ) : pbPageRows.map((r, idx) => {
                  const e = model.allEmployees.find((emp) => emp.id === r.employeeId) || model.employees.find((emp) => emp.id === r.employeeId);
                  const slot = (n: number) => e?.projectHistory?.find((h) => h.slot === n)?.projectName || "—";
                  const cell = (v: unknown) => {
                    const s = String(v ?? "").trim();
                    return s && s !== "-" ? s : "—";
                  };
                  return (
                    <tr key={`${r.id}-${idx}`} className="border-t border-border/40 hover:bg-muted/20">
                      <td className="px-3 py-2 tabular-nums text-muted-foreground">{(pbSafePage - 1) * PB_PAGE_SIZE + idx + 1}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.sourceEmployeeId || r.employeeId)}</td>
                      <td className="px-3 py-2 font-medium text-foreground">{cell(e?.name || r.employeeName)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.managerName)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.lob || pbProject?.name)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.employmentCategory)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.officialEmail || e?.email)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.designation || r.designation)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.workMode || r.workMode)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.normalizedLocation || e?.location)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.joinedOn)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.employmentEndDate)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.sapStatus)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.firstLwd || e?.firstLwdRaw)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.secondLwd || e?.secondLwdRaw)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.thirdLwd || e?.thirdLwdRaw)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{slot(1)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{slot(2)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{slot(3)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{slot(4)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{slot(5)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.language)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{cell(e?.opsComments)}</td>
                      <td className="px-3 py-2 text-muted-foreground">—</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <Pagination
            page={pbSafePage}
            pageSize={PB_PAGE_SIZE}
            total={pbFilteredEmployees.length}
            onPageChange={setPbPage}
          />

          <div className="flex items-center justify-end border-t border-border/60 pt-2">
            <Button variant="outline" size="sm" onClick={closeProjectEmployees}>Close</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={languageOpen} onOpenChange={setLanguageOpen}>
        <DialogContent className="max-w-[96vw] sm:max-w-[96vw] w-[min(96vw,1100px)] h-[90vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="pr-8">Employee Skills Breakdown</DialogTitle>
            <p className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
                Live
              </span>
              <span>·</span>
              <span>{formatNumber(languageEmployeesWithInfo)} employee(s) with language information</span>
              <span>·</span>
              <span>{formatNumber(languageTotalRows)} matching record(s)</span>
            </p>
          </DialogHeader>


          <div className="flex flex-wrap items-center gap-2 pb-2">
            <SearchInput
              value={languageSearch}
              onChange={(value) => { setLanguageSearch(value); setLanguagePage(1); }}
              placeholder="Search employee name or ID"
              label="Search language records"
              className="sm:w-64"
            />
            <Select value={languageCategory} onValueChange={(v) => { setLanguageCategory((v as "all" | "english" | "multilingual" | "tech") || "all"); setLanguagePage(1); }}>
              <SelectTrigger className="h-8 w-40 text-xs">
                <SelectValue placeholder="Category" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All categories</SelectItem>
                <SelectItem value="tech">Tech</SelectItem>
                <SelectItem value="english">English</SelectItem>
                <SelectItem value="multilingual">Multilingual</SelectItem>
              </SelectContent>
            </Select>
            <Select value={languageProject} onValueChange={(v) => { setLanguageProject(v || "all"); setLanguagePage(1); }}>
              <SelectTrigger className="h-8 w-44 text-xs">
                <SelectValue placeholder="Project" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All projects</SelectItem>
                {model.projects.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={languageDesignation} onValueChange={(v) => { setLanguageDesignation(v || "all"); setLanguagePage(1); }}>
              <SelectTrigger className="h-8 w-40 text-xs">
                <SelectValue placeholder="Designation" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All designations</SelectItem>
                {Array.from(new Set(model.employees.map((e) => e.designation).filter(Boolean))).sort().map((d) => <SelectItem key={String(d)} value={String(d)}>{String(d)}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={languageManager} onValueChange={(v) => { setLanguageManager(v || "all"); setLanguagePage(1); }}>
              <SelectTrigger className="h-8 w-40 text-xs">
                <SelectValue placeholder="Manager" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All managers</SelectItem>
                {Array.from(new Map(model.employees.filter((e) => e.managerId).map((e) => [e.managerId, e.managerName || e.managerId])).entries()).sort((a,b)=>String(a[1]).localeCompare(String(b[1]))).map(([id,name]) => <SelectItem key={String(id)} value={String(id)}>{String(name)}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={languageWorkMode} onValueChange={(v) => { setLanguageWorkMode(v || "all"); setLanguagePage(1); }}>
              <SelectTrigger className="h-8 w-36 text-xs">
                <SelectValue placeholder="Work mode" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All work modes</SelectItem>
                {Array.from(new Set(model.employees.map((e) => e.workMode).filter(Boolean))).sort().map((m) => <SelectItem key={String(m)} value={String(m)}>{String(m)}</SelectItem>)}
              </SelectContent>
            </Select>
            <span className="ml-auto text-[10.5px] text-muted-foreground">
              {languageSearch.trim() || languageCategory !== "all" || languageProject !== "all" || languageDesignation !== "all" || languageManager !== "all" || languageWorkMode !== "all"
                ? `${formatNumber(languageTotalRows)} matching record(s)`
                : `${formatNumber(languageTotalRows)} total record(s)`}
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void exportLanguageBreakdown()}
              disabled={languageExporting || languageLoading}
              title="Export language breakdown as Excel"
            >
              <Download className="size-3.5" /> {languageExporting ? "Exporting…" : "Export Excel"}
            </Button>
          </div>

          <div className="flex-1 min-h-0 overflow-auto rounded border border-border/60">
            <table className="w-full min-w-[2200px] text-xs">
              <thead>
                <tr className="bg-muted/20 text-left">
                  {["S.No","EMP ID","Name","Manager","Current Project","Role","Official Email ID","Designation","Work Mode","Work Location","Start Date","End date","SAP Status","1st LWD","2nd LWD","3rd LWD","Project 1","Project 2","Project 3","Project 4","Project 5","Language","Ops Comments","ACTIONS"].map((h) => (
                    <th key={h} className="sticky top-0 z-10 bg-muted/20 px-3 py-2 text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {languageLoading ? (
                  <tr><td colSpan={24} className="px-3 py-10 text-center text-sm text-muted-foreground">Loading language records…</td></tr>
                ) : languageError ? (
                  <tr>
                    <td colSpan={24} className="px-3 py-10 text-center text-sm text-muted-foreground">
                      {languageError}
                      <button type="button" className="ml-2 cursor-pointer font-medium text-primary hover:underline" onClick={() => void loadLanguageBreakdown({ page: languagePage, search: languageSearch, category: languageCategory, project: languageProject, designation: languageDesignation, manager: languageManager, workMode: languageWorkMode })}>Retry</button>
                    </td>
                  </tr>
                ) : languageRows.length === 0 ? (
                  <tr><td colSpan={24} className="px-3 py-10 text-center text-sm text-muted-foreground">{languageSearch.trim() || languageCategory !== "all" || languageProject !== "all" || languageDesignation !== "all" || languageManager !== "all" || languageWorkMode !== "all" ? "No employees match the selected filters." : "No language information is available for the current workforce scope."}</td></tr>
                ) : languageRows.map((row, idx) => {
                  const e = model.allEmployees.find((emp) => emp.id === (row.employeeCode || row.employeeId) || emp.sourceEmployeeId === row.employeeId) || model.employees.find((emp) => emp.id === (row.employeeCode || row.employeeId));
                  const slot = (n: number) => e?.projectHistory?.find((h) => h.slot === n)?.projectName || "—";
                  const cell = (v: unknown) => { const s = String(v ?? "").trim(); return s && s !== "-" ? s : "—"; };
                  return (
                  <tr key={`${row.employeeCode ?? row.employeeId ?? "emp"}-${idx}`} className="border-t border-border/40 hover:bg-muted/20">
                    <td className="px-3 py-2 text-muted-foreground">{(languagePage - 1) * LANGUAGE_PAGE_SIZE + idx + 1}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e?.sourceEmployeeId || row.employeeId)}</td>
                    <td className="px-3 py-2 font-medium text-foreground">{cell(e?.name || row.employeeName)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e?.managerName || row.manager)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e?.lob || row.projectName)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e?.employmentCategory)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e?.officialEmail || e?.email)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e?.designation || row.designation)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e?.workMode || row.workMode)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e?.normalizedLocation || e?.location)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e?.joinedOn)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e?.employmentEndDate)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e?.sapStatus)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e?.firstLwd || e?.firstLwdRaw)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e?.secondLwd || e?.secondLwdRaw)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e?.thirdLwd || e?.thirdLwdRaw)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{slot(1)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{slot(2)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{slot(3)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{slot(4)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{slot(5)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e?.language || row.english || row.multilingual)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{cell(e?.opsComments)}</td>
                    <td className="px-3 py-2 text-muted-foreground">—</td>
                  </tr>
                );})}
              </tbody>
            </table>
          </div>

          <Pagination
            page={languagePage}
            pageSize={LANGUAGE_PAGE_SIZE}
            total={languageTotalRows}
            onPageChange={setLanguagePage}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={noticeOpen} onOpenChange={setNoticeOpen}>
        <DialogContent className="max-w-[96vw] sm:max-w-[96vw] w-[min(96vw,1100px)] h-[90vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="pr-8">Employees serving notice</DialogTitle>
            <p className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-warning" aria-hidden="true" />
                Notice
              </span>
              <span>·</span>
              <span>{formatNumber(noticeTotal)} employee(s) serving notice</span>
              <span>·</span>
              <span>{formatPercent(noticeWorkforceTotal ? noticeTotal / noticeWorkforceTotal : 0, 1)} of workforce</span>
            </p>
          </DialogHeader>

          <div className="grid gap-2 sm:grid-cols-3">
            <button type="button" onClick={() => { setNoticeCategoryFilter('critical'); setNoticePage(1); }} className={cn("rounded-xl border px-3 py-2.5 text-left transition", noticeCategoryFilter==='critical' ? "ring-2 ring-danger/30" : "", "border-danger/25 bg-danger/5")}>
              <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-danger">Critical (0-7 days)</p>
              <p className="mt-1 text-lg font-semibold text-danger">{formatNumber(noticeCriticalCount)}</p>
              <p className="text-[10px] text-danger/80">Notice ending soon</p>
            </button>
            <button type="button" onClick={() => { setNoticeCategoryFilter('warning'); setNoticePage(1); }} className={cn("rounded-xl border px-3 py-2.5 text-left transition", noticeCategoryFilter==='warning' ? "ring-2 ring-amber-400/40" : "", "border-amber-300/70 bg-amber-50")}>
              <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-amber-800">Warning (8-14 days)</p>
              <p className="mt-1 text-lg font-semibold text-amber-900">{formatNumber(noticeWarningCount)}</p>
              <p className="text-[10px] text-amber-800/80">Notice period approaching</p>
            </button>
            <button type="button" onClick={() => { setNoticeCategoryFilter('normal'); setNoticePage(1); }} className={cn("rounded-xl border px-3 py-2.5 text-left transition", noticeCategoryFilter==='normal' ? "ring-2 ring-emerald-400/40" : "", "border-emerald-300/70 bg-emerald-50")}>
              <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-emerald-800">Sufficient (15+ days)</p>
              <p className="mt-1 text-lg font-semibold text-emerald-900">{formatNumber(noticeNormalCount)}</p>
              <p className="text-[10px] text-emerald-800/80">Not critical / sufficient notice period</p>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 pb-2">
            <SearchInput
              value={noticeSearch}
              onChange={(value) => { setNoticeSearch(value); setNoticePage(1); }}
              placeholder="Search employee name or ID"
              label="Search notice employees"
              className="sm:w-64"
            />
            <Select value={noticeManager} onValueChange={(v) => { setNoticeManager(v ?? "all"); setNoticePage(1); }}>
              <SelectTrigger className="h-8 w-40 text-xs">
                <SelectValue placeholder="Manager" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All managers</SelectItem>
                {Array.from(new Set(model.employees.map((e) => (e as unknown as { managerName?: string }).managerName).filter((v): v is string => Boolean(v)))).sort().map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={noticeProject} onValueChange={(v) => { setNoticeProject(v ?? "all"); setNoticePage(1); }}>
              <SelectTrigger className="h-8 w-44 text-xs">
                <SelectValue placeholder="Current Project" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All projects</SelectItem>
                {Array.from(new Set(model.allProjects.map((p) => p.name).filter(Boolean))).sort().map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={noticeDesignation} onValueChange={(v) => { setNoticeDesignation(v ?? "all"); setNoticePage(1); }}>
              <SelectTrigger className="h-8 w-40 text-xs">
                <SelectValue placeholder="Designation" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All designations</SelectItem>
                {Array.from(new Set(model.employees.map((e) => e.designation).filter((v): v is string => Boolean(v)))).sort().map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={noticeWorkMode} onValueChange={(v) => { setNoticeWorkMode(v ?? "all"); setNoticePage(1); }}>
              <SelectTrigger className="h-8 w-36 text-xs">
                <SelectValue placeholder="Work mode" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All work modes</SelectItem>
                {Array.from(new Set(model.employees.map((e) => (e as unknown as { workMode?: string }).workMode).filter((v): v is string => Boolean(v)))).sort().map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={noticeCategoryFilter} onValueChange={(v) => { setNoticeCategoryFilter((v as 'all'|'critical'|'warning'|'normal') || 'all'); setNoticePage(1); }}>
              <SelectTrigger className="h-8 w-48 text-xs"><SelectValue placeholder="Notice category" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All notice categories</SelectItem>
                <SelectItem value="critical">Critical (0-7 days)</SelectItem>
                <SelectItem value="warning">Warning (8-14 days)</SelectItem>
                <SelectItem value="normal">Sufficient (15+ days)</SelectItem>
              </SelectContent>
            </Select>
            <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={() => { setNoticeSearch(""); setNoticeManager("all"); setNoticeProject("all"); setNoticeDesignation("all"); setNoticeWorkMode("all"); setNoticeCategoryFilter("all"); setNoticePage(1); }}>Clear</Button>
            <span className="ml-auto text-[10.5px] text-muted-foreground">
              {noticeSearch.trim() || noticeManager !== "all" || noticeProject !== "all" || noticeDesignation !== "all" || noticeWorkMode !== "all" || noticeCategoryFilter !== "all"
                ? `${formatNumber(noticeTotal)} matching record(s)`
                : `${formatNumber(noticeTotal)} total record(s)`}
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                setNoticeExporting(true);
                try {
                  const all: NoticeRow[] = [];
                  let page = 1;
                  for (;;) {
                    const params = new URLSearchParams();
                    if (noticeSearch.trim()) params.set("search", noticeSearch.trim());
                    if (noticeManager !== "all") params.set("managerName", noticeManager);
                    if (noticeDesignation !== "all") params.set("designation", noticeDesignation);
                    if (noticeProject !== "all") params.set("projectName", noticeProject);
                    if (noticeWorkMode !== "all") params.set("workMode", noticeWorkMode);
                    if (noticeCategoryFilter !== "all") params.set("noticeCategory", noticeCategoryFilter);
                    if (model.filters.employmentType && model.filters.employmentType !== "all") params.set("employmentType", String(model.filters.employmentType));
                    if (model.filters.projectId && model.filters.projectId !== "all" && noticeProject === "all") params.set("projectId", String(model.filters.projectId));
                    if (model.filters.managerId && model.filters.managerId !== "all" && noticeManager === "all") params.set("managerId", String(model.filters.managerId));
                    if (model.filters.dateRange && model.filters.dateRange !== "all") params.set("dateRange", String(model.filters.dateRange));
                    params.set("page", String(page));
                    params.set("pageSize", "200");
                    const res = await apiFetch<{ data: { rows: NoticeRow[]; total: number } }>(`/workforce/notice-breakdown?${params.toString()}`);
                    all.push(...(res.data.rows || []));
                    if (all.length >= (res.data.total || 0) || (res.data.rows || []).length === 0) break;
                    page += 1;
                  }
                  if (!all.length) { toast.error("Nothing to export"); return; }
                  const headers = ["S.NO","NOTICE CATEGORY","DAYS REMAINING","EMP ID","NAME","MANAGER","CURRENT PROJECT","ROLE","OFFICIAL EMAIL ID","DESIGNATION","WORK MODE","WORK LOCATION","START DATE","END DATE","SAP STATUS","1ST LWD","2ND LWD","3RD LWD","PROJECT 1","PROJECT 2","PROJECT 3","PROJECT 4","PROJECT 5","LANGUAGE","OPS COMMENTS","ACTIONS"];
                  downloadXlsxWorkbook([{
                    name: "Notice Employees",
                    headers,
                    rows: all.map((r) => ({
                      "S.NO": r.sno,
                      "NOTICE CATEGORY": r.noticeCategory === "critical" ? "Critical (0-7 days)" : r.noticeCategory === "warning" ? "Warning (8-14 days)" : r.noticeCategory === "normal" ? "Sufficient (15+ days)" : "",
                      "DAYS REMAINING": r.daysRemaining ?? "",
                      "EMP ID": r.empId, "NAME": r.name, "MANAGER": r.managerName, "CURRENT PROJECT": r.currentProject,
                      "ROLE": r.role, "OFFICIAL EMAIL ID": r.officialEmail, "DESIGNATION": r.designation, "WORK MODE": r.workMode,
                      "WORK LOCATION": r.workLocation, "START DATE": r.startDate, "END DATE": r.endDate, "SAP STATUS": r.sapStatus,
                      "1ST LWD": r.firstLwd, "2ND LWD": r.secondLwd, "3RD LWD": r.thirdLwd, "PROJECT 1": r.project1, "PROJECT 2": r.project2,
                      "PROJECT 3": r.project3, "PROJECT 4": r.project4, "PROJECT 5": r.project5, "LANGUAGE": r.language, "OPS COMMENTS": r.opsComments, "ACTIONS": "",
                    })),
                  }], `notice-employees-${new Date().toISOString().slice(0,10)}.xlsx`);
                  toast.success("Export ready", { description: `${all.length} notice employee(s) exported.` });
                } catch (err) {
                  toast.error("Export failed", { description: err instanceof Error ? err.message : String(err) });
                } finally { setNoticeExporting(false); }
              }}
              disabled={noticeExporting || noticeLoading}
              title="Export notice employees as Excel"
            >
              <Download className="size-3.5" /> {noticeExporting ? "Exporting…" : "Export Excel"}
            </Button>
          </div>

          <div className="flex-1 min-h-0 overflow-auto rounded border border-border/60">
            <table className="w-full min-w-[2800px] text-xs table-fixed border-separate border-spacing-0">
              <colgroup>
                <col style={{ width: 65 }} /><col style={{ width: 170 }} /><col style={{ width: 90 }} /><col style={{ width: 100 }} /><col style={{ width: 180 }} /><col style={{ width: 170 }} /><col style={{ width: 170 }} />
                <col style={{ width: 120 }} /><col style={{ width: 230 }} /><col style={{ width: 150 }} /><col style={{ width: 110 }} /><col style={{ width: 140 }} />
                <col style={{ width: 120 }} /><col style={{ width: 120 }} /><col style={{ width: 120 }} /><col style={{ width: 120 }} /><col style={{ width: 120 }} />
                <col style={{ width: 120 }} /><col style={{ width: 150 }} /><col style={{ width: 150 }} /><col style={{ width: 150 }} /><col style={{ width: 150 }} />
                <col style={{ width: 150 }} /><col style={{ width: 130 }} /><col style={{ width: 240 }} /><col style={{ width: 100 }} />
              </colgroup>
              <thead>
                <tr className="bg-muted/20 text-left">
                  {["S.NO","NOTICE CATEGORY","DAYS LEFT","EMP ID","NAME","MANAGER","CURRENT PROJECT","ROLE","OFFICIAL EMAIL ID","DESIGNATION","WORK MODE","WORK LOCATION","START DATE","END DATE","SAP STATUS","1ST LWD","2ND LWD","3RD LWD","PROJECT 1","PROJECT 2","PROJECT 3","PROJECT 4","PROJECT 5","LANGUAGE","OPS COMMENTS","ACTIONS"].map((h) => (
                    <th key={h} className="sticky top-0 z-10 bg-muted/20 px-3 py-2 text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {noticeLoading ? (
                  <tr><td colSpan={24} className="px-3 py-10 text-center text-sm text-muted-foreground">Loading notice employees…</td></tr>
                ) : noticeRows.length === 0 ? (
                  <tr><td colSpan={24} className="px-3 py-10 text-center text-sm text-muted-foreground">{noticeSearch.trim() || noticeManager !== "all" || noticeProject !== "all" || noticeDesignation !== "all" || noticeWorkMode !== "all" ? "No employees match the selected filters." : "No employees currently serving notice for the current workforce scope."}</td></tr>
                ) : noticeRows.map((r) => {
                  const cell = (v: unknown) => { const s = String(v ?? "").trim(); return s && s !== "-" ? s : "—"; };
                  const isHighlighted = !!noticeHighlightEmployeeId && (r.id === noticeHighlightEmployeeId || r.empId === noticeHighlightEmployeeId);
                  const catLabel = r.noticeCategory === "critical" ? "Critical (0-7 days)" : r.noticeCategory === "warning" ? "Warning (8-14 days)" : r.noticeCategory === "normal" ? "Sufficient (15+ days)" : "—";
                  return (
                  <tr key={r.id} className={cn("border-t border-border/40 hover:bg-muted/20", isHighlighted && "bg-danger/5 ring-1 ring-inset ring-danger/20")}>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{r.sno}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset",
                        r.noticeCategory === "critical" ? "bg-danger/10 text-danger ring-danger/25" :
                        r.noticeCategory === "warning" ? "bg-warning/15 text-foreground ring-warning/35" :
                        r.noticeCategory === "normal" ? "bg-success/12 text-success ring-success/25" :
                        "bg-muted/60 text-muted-foreground ring-border")}>{catLabel}</span>
                    </td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{r.daysRemaining ?? "—"}</td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap" title={cell(r.empId)}><div className="truncate">{cell(r.empId)}</div></td>
                    <td className="px-3 py-2 font-medium text-foreground whitespace-nowrap" title={cell(r.name)}><div className="truncate">{cell(r.name)}</div></td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap" title={cell(r.managerName)}><div className="truncate">{cell(r.managerName)}</div></td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap" title={cell(r.currentProject)}><div className="truncate">{cell(r.currentProject)}</div></td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap" title={cell(r.role)}><div className="truncate">{cell(r.role)}</div></td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap" title={cell(r.officialEmail)}><div className="truncate">{cell(r.officialEmail)}</div></td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap" title={cell(r.designation)}><div className="truncate">{cell(r.designation)}</div></td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap" title={cell(r.workMode)}><div className="truncate">{cell(r.workMode)}</div></td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap" title={cell(r.workLocation)}><div className="truncate">{cell(r.workLocation)}</div></td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{cell(r.startDate)}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <div className={cn("text-muted-foreground", r.criticalNotice ? "text-danger font-medium" : r.warningNotice ? "text-amber-700 font-medium" : r.normalNotice ? "text-emerald-700 font-medium" : "")}>{cell(r.endDate)}</div>
                    </td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{cell(r.sapStatus)}</td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{cell(r.firstLwd)}</td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{cell(r.secondLwd)}</td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{cell(r.thirdLwd)}</td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap" title={cell(r.project1)}><div className="truncate">{cell(r.project1)}</div></td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap" title={cell(r.project2)}><div className="truncate">{cell(r.project2)}</div></td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap" title={cell(r.project3)}><div className="truncate">{cell(r.project3)}</div></td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap" title={cell(r.project4)}><div className="truncate">{cell(r.project4)}</div></td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap" title={cell(r.project5)}><div className="truncate">{cell(r.project5)}</div></td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap" title={cell(r.language)}><div className="truncate">{cell(r.language)}</div></td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap" title={cell(r.opsComments)}><div className="truncate">{cell(r.opsComments)}</div></td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">
                      <button type="button" className="font-medium text-primary hover:underline" onClick={() => { setSelectedEmployee(r.id); setDrawerOpen(true); }}>View</button>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <Pagination
            page={noticePage}
            pageSize={noticePageSize}
            total={noticeTotal}
            onPageChange={setNoticePage}
          />
        </DialogContent>
      </Dialog>

      <EmployeeDrawer
        employeeId={selectedEmployee}
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
      />
    </div>
  );
}
