"use client";

import * as React from "react";
import type {
  Alert,
  AlertStatus,
  DashboardFilters,
  EmailPreview,
  Employee,
  NotificationSettings,
  Project,
  ProjectManager,
} from "@/types";
import { DEFAULT_FILTERS, type DashboardModel } from "@/lib/services";
import { apiFetch, API_BASE, getAccessToken } from "@/lib/api/client";
import { DASHBOARD_DATA_MUTATED, DASHBOARD_DATA_REFRESHED, isDashboardDataVersionKey, notifyDashboardDataChanged } from "@/lib/data-events";
import { formatDateTime } from "@/lib/utils/date";
import { useAuth } from "@/components/providers/auth-provider";

export const CURRENT_USER = {
  name: "Ananya Rao",
  role: "Project Manager",
  email: "ananya.rao@fallkm.tech",
  employeeId: "FKL-001",
};

const EMPTY_MODEL: DashboardModel = {
  asOf: "2026-12-16T09:30:00+05:30",
  asOfDate: "2026-12-16",
  filters: DEFAULT_FILTERS,
  projects: [],
  allProjects: [],
  employees: [],
  allEmployees: [],
  assignments: [],
  managers: [],
  movements: [],
  alerts: [],
  systemAlerts: [],
  metrics: [],
  allMetrics: [],
  plans: [],
  summary: {
    totalActiveProjects: 0, totalWorkforce: 0, fteHeadcount: 0, contractHeadcount: 0, otherHeadcount: 0,
    activeEmployees: 0, inactiveEmployees: 0,
    overallUtilization: 0, onTrack: 0, atRisk: 0, delayed: 0, overallProgress: 0,
    capacityAvailableFte: 0, capacityAvailableHours: 0, allocatedHeadcount: 0, availableHeadcount: 0,
    plannedHours: 0, actualHours: 0, expectedAHT: 0, actualAHT: 0,
  },
  notificationSettings: {
    companyEmail: "", enabledCategories: [], minimumSeverity: "high", frequency: "immediate",
    escalationAfterMinutes: 30, escalationRecipients: "", includeProjectDetails: true,
    sendCriticalImmediately: true, quietHoursEnabled: true, quietHoursStart: "22:00", quietHoursEnd: "07:00",
  },
  assumptions: { hoursPerDay: 8, targetUtilization: 0.85, contractFteFactor: 0.85, addThreshold: 1.2, reduceThreshold: 1.2, ahtTolerance: 0.08 },
  generatedAt: "2026-12-16T09:30:00+05:30",
};

interface DashboardContextValue {
  model: DashboardModel;
  loading: boolean;
  error: string | null;
  refresh: (opts?: { silent?: boolean }) => Promise<void>;
  lastRefreshedAt: string | null;
  filters: DashboardFilters;
  setFilters: (patch: Partial<DashboardFilters>) => void;
  resetFilters: () => void;
  activeFilterCount: number;
  /** Contract/project alerts only (excludes Superuser system notifications). */
  alerts: Alert[];
  openAlerts: Alert[];
  alertCounts: Record<AlertStatus, number>;
  /** Superuser-only system notifications (e.g. Workforce Dump stale). */
  systemAlerts: Alert[];
  acknowledgeAlert: (id: string, note?: string) => Promise<void>;
  assignAlert: (id: string, owner: string, note?: string) => Promise<void>;
  resolveAlert: (id: string, note?: string) => Promise<void>;
  reopenAlert: (id: string) => Promise<void>;
  notificationSettings: NotificationSettings;
  updateNotificationSettings: (patch: Partial<NotificationSettings>) => void;
  saveNotificationSettings: (settings?: NotificationSettings) => Promise<void>;
  buildEmailPreview: (alert: Alert) => EmailPreview;
  projectsById: Map<string, Project>;
  managersById: Map<string, ProjectManager>;
  employeesById: Map<string, Employee>;
  getManagerHierarchy: (project: Project) => { role: string; manager: ProjectManager | null }[];
}

const DashboardContext = React.createContext<DashboardContextValue | null>(null);

function qs(filters: DashboardFilters): string {
  const p = new URLSearchParams();
  (Object.keys(filters) as Array<keyof DashboardFilters>).forEach((k) => {
    const v = filters[k];
    if (v !== undefined && v !== null && String(v) !== "") p.set(k, String(v));
  });
  const s = p.toString();
  return s ? `?${s}` : "";
}

export function DashboardProvider({ children }: { children: React.ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const [filters, setFiltersState] = React.useState<DashboardFilters>(DEFAULT_FILTERS);
  const [model, setModel] = React.useState<DashboardModel>(EMPTY_MODEL);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [lastRefreshedAt, setLastRefreshedAt] = React.useState<string | null>(null);
  const [notificationDraft, setNotificationDraft] = React.useState<NotificationSettings | null>(null);

  const refresh = React.useCallback(async (opts?: { silent?: boolean }) => {
    if (!user) return;
    if (!opts?.silent) setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ data: DashboardModel }>(`/dashboard${qs(filters)}`);
      setModel(res.data);
      // Snapshot indicator reflects the last successful data refresh, not the live clock.
      setLastRefreshedAt(new Date().toISOString());
      if (!opts?.silent) setNotificationDraft(res.data.notificationSettings);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(DASHBOARD_DATA_REFRESHED));
      }
    } catch (err: unknown) {
      if (opts?.silent) {
        console.warn("Dashboard background refresh failed", err);
      } else {
        setError(err instanceof Error ? err.message : "Failed to load dashboard");
      }
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, [user, filters]);

  React.useEffect(() => {
    if (authLoading) return;
    if (!user) {
      const t = setTimeout(() => { setModel(EMPTY_MODEL); setLoading(false); }, 0);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on auth/filter change
    void refresh();
  }, [authLoading, user, refresh]);

  React.useEffect(() => {
    if (authLoading || !user) return;
    const tick = () => {
      if (document.visibilityState === "visible") void refresh({ silent: true });
    };
    const onMutated = () => { void refresh({ silent: true }); };
    // An import in another tab bumps the shared version key; refresh this tab too.
    const onStorage = (event: StorageEvent) => {
      if (isDashboardDataVersionKey(event.key)) void refresh({ silent: true });
    };
    const id = window.setInterval(tick, 10000);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener(DASHBOARD_DATA_MUTATED, onMutated);
    window.addEventListener("storage", onStorage);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener(DASHBOARD_DATA_MUTATED, onMutated);
      window.removeEventListener("storage", onStorage);
    };
  }, [authLoading, user, refresh]);

  // Cross-user/cross-instance realtime sync (DB-backed version, no in-memory bus).
  // Primary: fetch-based SSE (/sync/stream) for ~2s updates (works with Bearer auth).
  // Fallback: version polling (Vercel-safe) + focus/visibility checks.
  React.useEffect(() => {
    if (authLoading || !user) return;
    let cancelled = false;
    let lastVersion: number | null = null;
    let esAbort: AbortController | null = null;
    let reconnectTimer: number | null = null;

    const applyVersion = (v: number) => {
      if (cancelled || !Number.isFinite(v)) return;
      if (lastVersion === null) { lastVersion = v; return; }
      if (v !== lastVersion) { lastVersion = v; notifyDashboardDataChanged(); }
    };

    const check = async () => {
      try {
        const res = await apiFetch<{ data: { version: number } }>("/sync/version");
        applyVersion(Number(res?.data?.version ?? 0));
      } catch { /* silent */ }
    };

    const startSse = async () => {
      if (cancelled) return;
      esAbort?.abort();
      const ac = new AbortController();
      esAbort = ac;
      try {
        const token = getAccessToken();
        const res = await fetch(`${API_BASE}/sync/stream`, {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          credentials: "include",
          signal: ac.signal,
          cache: "no-store",
        });
        if (!res.ok || !res.body) throw new Error(`SSE ${res.status}`);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = "";
        while (!cancelled) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const parts = buf.split("\n\n");
          buf = parts.pop() || "";
          for (const part of parts) {
            const line = part.split("\n").find((l) => l.startsWith("data:"));
            if (!line) continue;
            try {
              const payload = JSON.parse(line.slice(5).trim());
              applyVersion(Number(payload?.version ?? NaN));
            } catch { /* ignore malformed */ }
          }
        }
      } catch {
        /* reconnect below */
      } finally {
        if (!cancelled) {
          reconnectTimer = window.setTimeout(() => { void startSse(); }, 1500);
        }
      }
    };

    void check();
    void startSse();
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void check();
    }, 10000); // fallback poll
    const onFocus = () => { void check(); };
    const onVis = () => { if (document.visibilityState === "visible") { void check(); } };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      esAbort?.abort();
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      window.clearInterval(id);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [authLoading, user]);

  const setFilters = React.useCallback((patch: Partial<DashboardFilters>) => {
    setFiltersState((current) => ({ ...current, ...patch }));
  }, []);
  const resetFilters = React.useCallback(() => setFiltersState(DEFAULT_FILTERS), []);

  const activeFilterCount = React.useMemo(() => {
    let count = 0;
    if (filters.projectId !== "all") count += 1;
    if (filters.designation !== "all") count += 1;
    if (filters.managerId !== "all") count += 1;
    if (filters.employmentType !== "all") count += 1;
    if (filters.dateRange !== "all") count += 1;
    return count;
  }, [filters]);

  const alerts = model.alerts;
  const openAlerts = React.useMemo(() => alerts.filter((a) => a.status !== "resolved"), [alerts]);
  const alertCounts = React.useMemo(() => alerts.reduce((acc, a) => { acc[a.status] += 1; return acc; }, { open: 0, acknowledged: 0, resolved: 0 } as Record<AlertStatus, number>), [alerts]);
  const systemAlerts = React.useMemo(() => model.systemAlerts ?? [], [model.systemAlerts]);

  const mutateAlert = React.useCallback(async (id: string, action: string, body?: Record<string, unknown>) => {
    await apiFetch(`/alerts/${encodeURIComponent(id)}/${action}`, { method: "POST", body: JSON.stringify(body ?? {}) });
    await refresh();
  }, [refresh]);

  const acknowledgeAlert = React.useCallback(async (id: string, note?: string) => { await mutateAlert(id, "acknowledge", { note }); }, [mutateAlert]);
  const assignAlert = React.useCallback(async (id: string, owner: string, note?: string) => { await mutateAlert(id, "assign", { owner, note }); }, [mutateAlert]);
  const resolveAlert = React.useCallback(async (id: string, note?: string) => { await mutateAlert(id, "resolve", { note }); }, [mutateAlert]);
  const reopenAlert = React.useCallback(async (id: string) => { await mutateAlert(id, "reopen", {}); }, [mutateAlert]);

  const notificationSettings = notificationDraft ?? model.notificationSettings;
  const updateNotificationSettings = React.useCallback((patch: Partial<NotificationSettings>) => {
    setNotificationDraft((cur) => ({ ...(cur ?? model.notificationSettings), ...patch }));
  }, [model.notificationSettings]);

  const saveNotificationSettings = React.useCallback(async (settings?: NotificationSettings) => {
    const next = settings ?? notificationDraft ?? model.notificationSettings;
    await apiFetch("/notification-settings", { method: "PUT", body: JSON.stringify(next) });
    await refresh();
  }, [notificationDraft, model.notificationSettings, refresh]);

  const projectsById = React.useMemo(() => new Map(model.allProjects.map((p) => [p.id, p])), [model.allProjects]);
  const managersById = React.useMemo(() => new Map(model.managers.map((m) => [m.employeeId, m])), [model.managers]);
  const employeesById = React.useMemo(() => new Map(model.allEmployees.map((e) => [e.id, e])), [model.allEmployees]);

  const getManagerHierarchy = React.useCallback((project: Project) => [
    { role: "Project Manager", manager: managersById.get(project.managerId) ?? null },
    { role: "Assistant Manager", manager: managersById.get(project.assistantManagerId) ?? null },
    { role: "Operations Manager", manager: managersById.get(project.operationsManagerId) ?? null },
    { role: "Senior Manager", manager: managersById.get(project.seniorManagerId) ?? null },
  ].filter((e) => e.manager !== null), [managersById]);

  const buildEmailPreview = React.useCallback((alert: Alert): EmailPreview => {
    const project = projectsById.get(alert.projectId);
    const alertRecord = alert as unknown as Record<string, unknown>;
    const alertProjectName =
      (typeof alertRecord.projectName === "string" && alertRecord.projectName.trim()) ||
      (typeof alertRecord.project_name_snapshot === "string" && alertRecord.project_name_snapshot.trim()) ||
      "";
    const projectLabel = project
      ? `${project.code} · ${project.name}`
      : alertProjectName || "—";
    const rows = [
      { label: "Severity", value: alert.severity.toUpperCase() },
      { label: "Project", value: projectLabel },
      { label: "Owner", value: alert.owner },
      { label: "Detected", value: formatDateTime(alert.detectedAt) },
      { label: "Metric", value: alert.metric },
      { label: "Threshold", value: alert.threshold },
      { label: "Category", value: alert.category.replaceAll("_", " ") },
    ];
    if (model.notificationSettings.includeProjectDetails && project) {
      rows.push(
        { label: "Project AHT", value: `${project.actualAHT}s actual / ${project.projectAHT}s plan` },
        { label: "Production", value: `${project.actualProduction.toLocaleString("en-IN")} of ${project.plannedProduction.toLocaleString("en-IN")} units` },
        { label: "ETA", value: project.eta },
      );
    }
    return {
      to: model.notificationSettings.companyEmail,
      from: "HAN DIGITAL Ops Signals <signals@fallkm.tech>",
      subject: `[${alert.severity.toUpperCase()}] ${alert.title}`,
      severity: alert.severity,
      intro: alert.description,
      rows,
      recommendedAction: alert.recommendedAction,
      generatedAt: new Date().toISOString(),
    };
  }, [model.notificationSettings, projectsById]);

  const value: DashboardContextValue = {
    model, loading, error, refresh, lastRefreshedAt, filters, setFilters, resetFilters, activeFilterCount,
    alerts, openAlerts, alertCounts, systemAlerts, acknowledgeAlert, assignAlert, resolveAlert, reopenAlert,
    notificationSettings, updateNotificationSettings, saveNotificationSettings, buildEmailPreview,
    projectsById, managersById, employeesById, getManagerHierarchy,
  };

  return <DashboardContext.Provider value={value}>{children}</DashboardContext.Provider>;
}

export function useDashboard(): DashboardContextValue {
  const ctx = React.useContext(DashboardContext);
  if (!ctx) throw new Error("useDashboard must be used inside <DashboardProvider>.");
  return ctx;
}
