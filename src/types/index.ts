/* ============================================================
   FALLKM TECH LLP — Operations Command
   Shared domain types. Every view consumes these contracts so a
   real API can replace the demo service without touching the UI.
   ============================================================ */

export type EmploymentType = "FTE" | "Contract";

export type RagStatus = "on_track" | "at_risk" | "delayed";

export type EmployeeStatus =
  | "Allocated"
  | "Partially Allocated"
  | "Available"
  | "On Leave";

export type Designation =
  | "Analyst"
  | "Senior Analyst"
  | "Team Lead"
  | "QA Specialist"
  | "Trainer"
  | "Project Manager"
  | "AM"
  | "OM"
  | "SM";

export type ManagerRole = "PM" | "AM" | "OM" | "SM";

export type Severity = "critical" | "high" | "medium" | "low";

export type AlertStatus = "open" | "acknowledged" | "resolved";

export type AlertCategory =
  | "eta_risk"
  | "headcount_shortage"
  | "excess_capacity"
  | "aht_threshold"
  | "progress_behind"
  | "utilization"
  | "missing_update"
  | "operational";

export type RecommendationType =
  | "add"
  | "reduce"
  | "maintain"
  | "investigate";

export type MovementType =
  | "transfer"
  | "promotion"
  | "allocation_change"
  | "onboarding"
  | "release";

export type Priority = "high" | "medium" | "low";

export type WorkType =
  | "Voice"
  | "Non-voice"
  | "Back office"
  | "Quality"
  | "Data"
  | "Blended";

export type MilestoneStatus = "complete" | "in_progress" | "pending" | "missed";

/* ------------------------------------------------------------------ people */

export interface Employee {
  id: string;
  name: string;
  email: string;
  designation: Designation;
  employmentType: EmploymentType;
  currentProjectId: string | null;
  previousProjectId: string | null;
  managerId: string; // employee id of the project manager
  allocationPercent: number;
  weeklyCapacityHours: number;
  availableCapacityHours: number;
  actualAHT: number; // seconds per unit
  expectedAHT: number; // seconds per unit
  productionProgress: number; // 0..1
  status: EmployeeStatus;
  joinedOn: string; // ISO date
  lastMovementOn: string | null;
  location: string;
  skills: string[];
  managerRole?: ManagerRole;
}

export interface ProjectManager {
  id: string;
  employeeId: string;
  name: string;
  role: ManagerRole;
  designation: Designation;
  email: string;
  projectIds: string[];
  avatarTint: string;
}

/* ---------------------------------------------------------------- projects */

export interface Milestone {
  id: string;
  name: string;
  dueDate: string;
  status: MilestoneStatus;
  progress: number; // 0..1
}

export type ProjectPhaseName = "feasibility" | "pilot" | "production" | "rework";

export interface ProjectPhase {
  id: string;
  name: ProjectPhaseName;
  startDate: string;
  endDate: string;
  status: MilestoneStatus;
}

export interface Project {
  id: string;
  code: string;
  name: string;
  client: string;
  businessUnit: string;
  workType: WorkType;
  priority: Priority;
  managerId: string; // employee id
  assistantManagerId: string;
  operationsManagerId: string;
  seniorManagerId: string;
  startDate: string;
  endDate: string;
  eta: string;
  phases: ProjectPhase[];
  projectAHT: number; // expected seconds per unit
  actualAHT: number; // current actual seconds per unit
  plannedProduction: number; // units
  actualProduction: number; // units
  lastUpdated: string; // ISO datetime
  milestones: Milestone[];
  tint: string;
}

export interface ProjectAssignment {
  id: string;
  projectId: string;
  employeeId: string;
  role: Designation;
  allocationPercent: number;
  startDate: string;
  endDate: string | null;
  employmentType: EmploymentType;
}

/* -------------------------------------------------------------- movements */

export interface EmployeeMovement {
  id: string;
  employeeId: string;
  previousProjectId: string | null;
  newProjectId: string | null;
  previousDesignation: Designation;
  newDesignation: Designation;
  effectiveDate: string;
  allocationBefore: number;
  allocationAfter: number;
  reason: string;
  approvedBy: string;
  type: MovementType;
}

/* ---------------------------------------------------------------- metrics */

export interface RiskIndicator {
  id: string;
  label: string;
  severity: Severity;
}

export interface ProjectMetrics {
  projectId: string;
  plannedProgress: number; // 0..1 based on elapsed schedule
  actualProgress: number; // 0..1 production / plan
  scheduleVariance: number; // actual - planned
  remainingUnits: number;
  projectedCompletion: string; // ISO date
  delayDays: number; // projected days beyond ETA
  productivityVariance: number; // (actualAHT - planAHT) / planAHT
  fteHeadcount: number;
  contractHeadcount: number;
  totalHeadcount: number;
  allocatedFte: number; // capacity weighted (contract factor applied)
  utilization: number; // 0..1
  rag: RagStatus;
  riskIndicators: RiskIndicator[];
  lastUpdated: string;
}

export interface CapacityPlan {
  projectId: string;
  remainingUnits: number;
  remainingHours: number;
  workingDaysLeft: number;
  requiredFte: number;
  allocatedFte: number;
  availableHours: number;
  allocatedHours: number;
  requiredHours: number;
  deficitHours: number;
  surplusHours: number;
  capacityGap: number; // required - allocated
  recommendation: RecommendationType;
  rationale: string;
  confidence: number; // 0..100
}

export interface CapacityAssumptions {
  hoursPerDay: number;
  targetUtilization: number; // 0..1
  contractFteFactor: number; // 0..1
  addThreshold: number; // FTE
  reduceThreshold: number; // FTE
  ahtTolerance: number; // 0..1
}

/* ----------------------------------------------------------------- alerts */

export interface AlertEvent {
  id: string;
  at: string;
  actor: string;
  action: string;
  note?: string;
}

export interface Alert {
  id: string;
  projectId: string;
  severity: Severity;
  category: AlertCategory;
  title: string;
  description: string;
  detectedAt: string;
  owner: string;
  metric: string;
  threshold: string;
  recommendedAction: string;
  status: AlertStatus;
  history: AlertEvent[];
}

/* ------------------------------------------------- notification settings */

export type NotificationFrequency =
  | "immediate"
  | "hourly"
  | "daily"
  | "weekly";

export interface NotificationSettings {
  companyEmail: string;
  enabledCategories: AlertCategory[];
  minimumSeverity: Severity;
  frequency: NotificationFrequency;
  escalationAfterMinutes: number;
  escalationRecipients: string;
  includeProjectDetails: boolean;
  sendCriticalImmediately: boolean;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
}

export interface EmailPreview {
  to: string;
  from: string;
  subject: string;
  severity: Severity;
  intro: string;
  rows: { label: string; value: string }[];
  recommendedAction: string;
  generatedAt: string;
}

/* -------------------------------------------------------------- dashboard */

export interface DashboardSummary {
  totalActiveProjects: number;
  totalWorkforce: number;
  fteHeadcount: number;
  contractHeadcount: number;
  overallUtilization: number; // 0..1
  onTrack: number;
  atRisk: number;
  delayed: number;
  overallProgress: number; // 0..1
  capacityAvailableFte: number;
  capacityAvailableHours: number;
  allocatedHeadcount: number;
  availableHeadcount: number;
  plannedHours: number;
  actualHours: number;
  expectedAHT: number;
  actualAHT: number;
}

/* ----------------------------------------------------------------- charts */

export interface ProgressSeriesPoint {
  label: string;
  periodEnd: string;
  planned: number;
  actual: number;
  remaining: number;
  plannedPct: number;
  actualPct: number;
}

export interface ProductivitySeriesPoint {
  label: string;
  periodEnd: string;
  plannedHours: number;
  actualHours: number;
  expectedAHT: number;
  actualAHT: number;
  utilization: number;
}

export interface DesignationStat {
  designation: Designation;
  headcount: number;
  fte: number;
  contract: number;
  allocated: number;
  available: number;
  avgAllocation: number;
  ahtEfficiency: number; // expected / actual
}

export interface HeatmapCell {
  employeeId: string;
  employeeName: string;
  weekLabel: string;
  variance: number; // % vs expected behaviour; positive is better throughput
}

/* ------------------------------------------------------------ app filters */

export type DateRangePreset = "30d" | "90d" | "qtd" | "ytd" | "all";

export interface DashboardFilters {
  dateRange: DateRangePreset;
  projectId: string | "all";
  designation: Designation | "all";
  managerId: string | "all";
  employmentType: EmploymentType | "all";
  search: string;
}

/* ---------------------------------------------------------- demo dataset */

export interface DemoSnapshot {
  asOf: string; // ISO datetime
  projects: Project[];
  employees: Employee[];
  assignments: ProjectAssignment[];
  managers: ProjectManager[];
  movements: EmployeeMovement[];
  alerts: Alert[];
  notificationSettings: NotificationSettings;
}

export interface ReportDefinition {
  id: string;
  title: string;
  description: string;
  category: "delivery" | "workforce" | "capacity" | "productivity" | "governance";
  formats: ("CSV" | "PDF")[];
  rows: number;
  lastGenerated: string;
  owner: string;
}
