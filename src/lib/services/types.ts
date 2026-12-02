import type {
  Alert,
  CapacityAssumptions,
  DashboardFilters,
  DashboardSummary,
  Employee,
  EmployeeMovement,
  Project,
  ProjectAssignment,
  ProjectManager,
  ProjectMetrics,
  CapacityPlan,
  NotificationSettings,
} from "@/types";

/**
 * The single contract the UI uses. Swap `mockDashboardService` for an
 * HTTP-backed implementation without touching any page or component.
 *
 * Every method accepts the active dashboard filters so the server can push
 * filtering and aggregation down to the database instead of transferring the
 * full programme.
 */
export interface DashboardService {
  getProjects(filters?: Partial<DashboardFilters>): Promise<Project[]>;
  getEmployees(filters?: Partial<DashboardFilters>): Promise<Employee[]>;
  getProjectMetrics(filters?: Partial<DashboardFilters>): Promise<ProjectMetrics[]>;
  getCapacityPlan(filters?: Partial<DashboardFilters>): Promise<CapacityPlan[]>;
  getAlerts(filters?: Partial<DashboardFilters>): Promise<Alert[]>;
  getEmployeeMovements(
    filters?: Partial<DashboardFilters>,
  ): Promise<EmployeeMovement[]>;
  getDashboardSummary(
    filters?: Partial<DashboardFilters>,
  ): Promise<DashboardSummary>;
  getAssignments?(filters?: Partial<DashboardFilters>): Promise<ProjectAssignment[]>;
  getManagers?(): Promise<ProjectManager[]>;
  getNotificationSettings?(): Promise<NotificationSettings>;
  getCapacityAssumptions?(): Promise<CapacityAssumptions>;
}
