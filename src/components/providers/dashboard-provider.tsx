"use client";

import * as React from "react";
import type {
  Alert,
  AlertEvent,
  AlertStatus,
  DashboardFilters,
  EmailPreview,
  Employee,
  NotificationSettings,
  Project,
  ProjectManager,
} from "@/types";
import {
  buildDashboardModel,
  DEFAULT_FILTERS,
  type DashboardModel,
} from "@/lib/services";
import { formatDateTime } from "@/lib/utils/date";
import { DEFAULT_NOTIFICATION_SETTINGS } from "@/lib/data/demo";

export const CURRENT_USER = {
  name: "Ananya Rao",
  role: "Project Manager",
  email: "ananya.rao@fallkm.tech",
  employeeId: "FKL-001",
};

type AlertOverride = Pick<Alert, "status" | "owner" | "history">;

interface DashboardContextValue {
  model: DashboardModel;
  filters: DashboardFilters;
  setFilters: (patch: Partial<DashboardFilters>) => void;
  resetFilters: () => void;
  activeFilterCount: number;
  alerts: Alert[];
  openAlerts: Alert[];
  alertCounts: Record<AlertStatus, number>;
  acknowledgeAlert: (id: string, note?: string) => void;
  assignAlert: (id: string, owner: string, note?: string) => void;
  resolveAlert: (id: string, note?: string) => void;
  reopenAlert: (id: string) => void;
  notificationSettings: NotificationSettings;
  updateNotificationSettings: (patch: Partial<NotificationSettings>) => void;
  buildEmailPreview: (alert: Alert) => EmailPreview;
  projectsById: Map<string, Project>;
  managersById: Map<string, ProjectManager>;
  employeesById: Map<string, Employee>;
  getManagerHierarchy: (project: Project) => {
    role: string;
    manager: ProjectManager | null;
  }[];
}

const DashboardContext = React.createContext<DashboardContextValue | null>(null);

function event(action: string, note?: string): AlertEvent {
  return {
    id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    at: new Date().toISOString(),
    actor: CURRENT_USER.name,
    action,
    note,
  };
}

export function DashboardProvider({ children }: { children: React.ReactNode }) {
  const [filters, setFiltersState] = React.useState<DashboardFilters>(DEFAULT_FILTERS);
  const [overrides, setOverrides] = React.useState<Record<string, AlertOverride>>({});
  const [notificationSettings, setNotificationSettings] =
    React.useState<NotificationSettings>(DEFAULT_NOTIFICATION_SETTINGS);

  const model = React.useMemo(() => buildDashboardModel(filters), [filters]);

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

  const alerts = React.useMemo(
    () =>
      model.alerts.map((alert) => {
        const override = overrides[alert.id];
        return override ? { ...alert, ...override } : alert;
      }),
    [model.alerts, overrides],
  );

  const openAlerts = React.useMemo(
    () => alerts.filter((alert) => alert.status !== "resolved"),
    [alerts],
  );

  const alertCounts = React.useMemo(
    () =>
      alerts.reduce(
        (acc, alert) => {
          acc[alert.status] += 1;
          return acc;
        },
        { open: 0, acknowledged: 0, resolved: 0 } as Record<AlertStatus, number>,
      ),
    [alerts],
  );

  const acknowledgeAlert = React.useCallback((id: string, note?: string) => {
    setOverrides((current) => {
      const alert = model.alerts.find((candidate) => candidate.id === id);
      if (!alert) return current;
      const base = current[id] ?? {
        status: alert.status,
        owner: alert.owner,
        history: alert.history,
      };
      return {
        ...current,
        [id]: {
          ...base,
          status: "acknowledged",
          history: [...base.history, event("Acknowledged", note)],
        },
      };
    });
  }, [model.alerts]);

  const assignAlert = React.useCallback((id: string, owner: string, note?: string) => {
    setOverrides((current) => {
      const alert = model.alerts.find((candidate) => candidate.id === id);
      if (!alert) return current;
      const base = current[id] ?? {
        status: alert.status,
        owner: alert.owner,
        history: alert.history,
      };
      return {
        ...current,
        [id]: {
          ...base,
          owner,
          status: base.status === "open" ? "acknowledged" : base.status,
          history: [...base.history, event(`Assigned to ${owner}`, note)],
        },
      };
    });
  }, [model.alerts]);

  const resolveAlert = React.useCallback((id: string, note?: string) => {
    setOverrides((current) => {
      const alert = model.alerts.find((candidate) => candidate.id === id);
      if (!alert) return current;
      const base = current[id] ?? {
        status: alert.status,
        owner: alert.owner,
        history: alert.history,
      };
      return {
        ...current,
        [id]: {
          ...base,
          status: "resolved",
          history: [...base.history, event("Resolved", note ?? "Resolved from the alert centre.")],
        },
      };
    });
  }, [model.alerts]);

  const reopenAlert = React.useCallback((id: string) => {
    setOverrides((current) => {
      const alert = model.alerts.find((candidate) => candidate.id === id);
      if (!alert) return current;
      const base = current[id] ?? {
        status: alert.status,
        owner: alert.owner,
        history: alert.history,
      };
      return {
        ...current,
        [id]: {
          ...base,
          status: "open",
          history: [...base.history, event("Reopened")],
        },
      };
    });
  }, [model.alerts]);

  const updateNotificationSettings = React.useCallback(
    (patch: Partial<NotificationSettings>) => {
      setNotificationSettings((current) => ({ ...current, ...patch }));
    },
    [],
  );

  const projectsById = React.useMemo(
    () => new Map(model.allProjects.map((project) => [project.id, project])),
    [model.allProjects],
  );

  const managersById = React.useMemo(
    () => new Map(model.managers.map((manager) => [manager.employeeId, manager])),
    [model.managers],
  );

  const employeesById = React.useMemo(
    () => new Map(model.allEmployees.map((employee) => [employee.id, employee])),
    [model.allEmployees],
  );

  const getManagerHierarchy = React.useCallback(
    (project: Project) =>
      [
        { role: "Project Manager", manager: managersById.get(project.managerId) ?? null },
        {
          role: "Assistant Manager",
          manager: managersById.get(project.assistantManagerId) ?? null,
        },
        {
          role: "Operations Manager",
          manager: managersById.get(project.operationsManagerId) ?? null,
        },
        { role: "Senior Manager", manager: managersById.get(project.seniorManagerId) ?? null },
      ].filter((entry) => entry.manager !== null),
    [managersById],
  );

  const buildEmailPreview = React.useCallback(
    (alert: Alert): EmailPreview => {
      const project = projectsById.get(alert.projectId);
      const rows = [
        { label: "Severity", value: alert.severity.toUpperCase() },
        { label: "Project", value: project ? `${project.code} · ${project.name}` : "—" },
        { label: "Client", value: project?.client ?? "—" },
        { label: "Owner", value: alert.owner },
        { label: "Detected", value: formatDateTime(alert.detectedAt) },
        { label: "Metric", value: alert.metric },
        { label: "Threshold", value: alert.threshold },
        { label: "Category", value: alert.category.replaceAll("_", " ") },
      ];
      if (notificationSettings.includeProjectDetails && project) {
        rows.push(
          { label: "Project AHT", value: `${project.actualAHT}s actual / ${project.projectAHT}s plan` },
          {
            label: "Production",
            value: `${project.actualProduction.toLocaleString("en-IN")} of ${project.plannedProduction.toLocaleString("en-IN")} units`,
          },
          { label: "ETA", value: project.eta },
        );
      }
      return {
        to: notificationSettings.companyEmail,
        from: "FALLKM Ops Signals <signals@fallkm.tech>",
        subject: `[${alert.severity.toUpperCase()}] ${alert.title}`,
        severity: alert.severity,
        intro: alert.description,
        rows,
        recommendedAction: alert.recommendedAction,
        generatedAt: new Date().toISOString(),
      };
    },
    [notificationSettings, projectsById],
  );

  const value: DashboardContextValue = {
    model,
    filters,
    setFilters,
    resetFilters,
    activeFilterCount,
    alerts,
    openAlerts,
    alertCounts,
    acknowledgeAlert,
    assignAlert,
    resolveAlert,
    reopenAlert,
    notificationSettings,
    updateNotificationSettings,
    buildEmailPreview,
    projectsById,
    managersById,
    employeesById,
    getManagerHierarchy,
  };

  return <DashboardContext.Provider value={value}>{children}</DashboardContext.Provider>;
}

export function useDashboard(): DashboardContextValue {
  const context = React.useContext(DashboardContext);
  if (!context) {
    throw new Error("useDashboard must be used inside <DashboardProvider>.");
  }
  return context;
}
