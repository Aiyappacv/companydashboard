import type {
  Alert,
  CapacityAssumptions,
  CapacityPlan,
  DashboardFilters,
  DashboardSummary,
  Designation,
  Employee,
  EmployeeMovement,
  Project,
  ProjectAssignment,
  ProjectManager,
  ProjectMetrics,
  NotificationSettings,
} from "@/types";
import { createBaseSnapshot, DEFAULT_CAPACITY_ASSUMPTIONS, DEFAULT_NOTIFICATION_SETTINGS } from "@/lib/data/demo";
import {
  computeAlerts,
  computeCapacityPlan,
  computeProjectMetrics,
  computeSummary,
  filterData,
} from "@/lib/calculations";
import { DATA_AS_OF_ISO, DATA_AS_OF_TIME } from "@/lib/utils/date";
import type { DashboardService } from "./types";

export const DEFAULT_FILTERS: DashboardFilters = {
  dateRange: "all",
  projectId: "all",
  designation: "all",
  managerId: "all",
  employmentType: "all",
  search: "",
};

export interface DashboardModel {
  asOf: string;
  asOfDate: string;
  filters: DashboardFilters;
  projects: Project[];
  allProjects: Project[];
  employees: Employee[];
  allEmployees: Employee[];
  assignments: ProjectAssignment[];
  managers: ProjectManager[];
  movements: EmployeeMovement[];
  alerts: Alert[];
  /** Superuser-only system notifications (e.g. Workforce Dump stale). Never contract alerts. */
  systemAlerts?: Alert[];
  metrics: ProjectMetrics[];
  allMetrics: ProjectMetrics[];
  plans: CapacityPlan[];
  summary: DashboardSummary;
  notificationSettings: NotificationSettings;
  assumptions: CapacityAssumptions;
  generatedAt: string;
}

const snapshot = createBaseSnapshot();

function resolveFilters(partial?: Partial<DashboardFilters>): DashboardFilters {
  return { ...DEFAULT_FILTERS, ...partial };
}

/**
 * Pure, synchronous model builder. Deterministic for a given filter set, which
 * keeps server and client renders identical and makes the demo snapshot easy
 * to cache.
 */
export function buildDashboardModel(
  partial?: Partial<DashboardFilters>,
  options?: {
    assumptions?: CapacityAssumptions;
    base?: typeof snapshot;
  },
): DashboardModel {
  const filters = resolveFilters(partial);
  const base = options?.base ?? snapshot;
  const assumptions = options?.assumptions ?? DEFAULT_CAPACITY_ASSUMPTIONS;
  const asOf = DATA_AS_OF_ISO;

  const { projects, employees } = filterData(base.projects, base.employees, filters);
  const projectIds = new Set(projects.map((project) => project.id));

  const allMetrics = base.projects.map((project) =>
    computeProjectMetrics(project, base.employees, asOf, assumptions),
  );
  const metrics = allMetrics.filter((metric) => projectIds.has(metric.projectId));
  const planMap = new Map(
    allMetrics.map((metric) => {
      const project = base.projects.find((candidate) => candidate.id === metric.projectId)!;
      return [metric.projectId, computeCapacityPlan(project, metric, asOf, assumptions)] as const;
    }),
  );
  const plans = metrics
    .map((metric) => planMap.get(metric.projectId))
    .filter((plan): plan is CapacityPlan => Boolean(plan));

  const allAlerts = computeAlerts(base.projects, allMetrics, [...planMap.values()], asOf);
  const alerts = allAlerts.filter((alert) => projectIds.has(alert.projectId));

  const filteredProjectIds = new Set(projects.map((project) => project.id));
  const movements = base.movements.filter(
    (movement) =>
      (movement.newProjectId && filteredProjectIds.has(movement.newProjectId)) ||
      (movement.previousProjectId && filteredProjectIds.has(movement.previousProjectId)),
  );

  const assignments = base.assignments.filter((assignment) =>
    filteredProjectIds.has(assignment.projectId),
  );

  return {
    asOf: base.asOf ?? DATA_AS_OF_TIME,
    asOfDate: asOf,
    filters,
    projects,
    allProjects: base.projects,
    employees,
    allEmployees: base.employees,
    assignments,
    managers: base.managers,
    movements,
    alerts,
    metrics,
    allMetrics,
    plans,
    summary: computeSummary(projects, employees, metrics, assumptions),
    notificationSettings: base.notificationSettings ?? DEFAULT_NOTIFICATION_SETTINGS,
    assumptions,
    generatedAt: DATA_AS_OF_TIME,
  };
}

async function withLatency<T>(value: T, ms = 0): Promise<T> {
  if (ms > 0) {
    await new Promise((resolve) => setTimeout(resolve, ms));
  }
  return value;
}

export const mockDashboardService: DashboardService = {
  async getProjects(filters) {
    return withLatency(buildDashboardModel(filters).projects, 120);
  },
  async getEmployees(filters) {
    return withLatency(buildDashboardModel(filters).employees, 120);
  },
  async getProjectMetrics(filters) {
    return withLatency(buildDashboardModel(filters).metrics, 120);
  },
  async getCapacityPlan(filters) {
    return withLatency(buildDashboardModel(filters).plans, 120);
  },
  async getAlerts(filters) {
    return withLatency(buildDashboardModel(filters).alerts, 120);
  },
  async getEmployeeMovements(filters) {
    return withLatency(buildDashboardModel(filters).movements, 120);
  },
  async getDashboardSummary(filters) {
    return withLatency(buildDashboardModel(filters).summary, 120);
  },
  async getAssignments(filters) {
    return withLatency(buildDashboardModel(filters).assignments, 120);
  },
  async getManagers() {
    return withLatency(snapshot.managers, 80);
  },
  async getNotificationSettings() {
    return withLatency(snapshot.notificationSettings, 80);
  },
  async getCapacityAssumptions() {
    return withLatency(DEFAULT_CAPACITY_ASSUMPTIONS, 80);
  },
};

export const PROJECT_MANAGERS = snapshot.managers;
export const DESIGNATIONS: Designation[] = [...new Set(snapshot.employees.map((employee) => employee.designation as Designation))];
export const DEMO_SNAPSHOT = snapshot;
