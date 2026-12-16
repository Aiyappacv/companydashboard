import type {
  Alert,
  CapacityAssumptions,
  CapacityPlan,
  DashboardFilters,
  DashboardSummary,
  DesignationStat,
  Employee,
  EmployeeMovement,
  HeatmapCell,
  ProductivitySeriesPoint,
  ProgressSeriesPoint,
  Project,
  ProjectMetrics,
  RagStatus,
  Severity,
} from "@/types";
import {
  addDays,
  clamp,
  DATA_AS_OF_ISO,
  diffDays,
  formatDate,
  formatMonth,
  periodEnds,
  workingDaysBetween,
} from "@/lib/utils/date";
import { DEFAULT_CAPACITY_ASSUMPTIONS } from "@/lib/data/demo";
import { formatAHT, formatHours, formatNumber } from "@/lib/utils/format";

const DAY_MS = 86_400_000;

/* ------------------------------------------------------------------ helpers */

function toDateOnly(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!text || ["-", "na", "n/a", "none", "null"].includes(text.toLowerCase())) return null;
  const iso = text.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : null;
}

/**
 * True when the latest known last-working day has already passed.
 *
 * Mirrors the backend rule in `app/services/employment.py`: every recorded
 * LWD stage and the employment end date can carry an extension, so the latest
 * of those dates is authoritative. The LWD itself counts as a working day.
 */
function employmentEnded(
  firstLwd?: unknown,
  secondLwd?: unknown,
  thirdLwd?: unknown,
  employmentEndDate?: unknown,
): boolean {
  const dates = [firstLwd, secondLwd, thirdLwd, employmentEndDate]
    .map(toDateOnly)
    .filter((value): value is string => value !== null);
  if (dates.length === 0) return false;
  const lastDay = dates.sort()[dates.length - 1];
  return lastDay < new Date().toISOString().slice(0, 10);
}

export function totals(projects: Project[]) {
  return projects.reduce(
    (acc, project) => {
      acc.planned += project.plannedProduction;
      acc.actual += project.actualProduction;
      acc.plannedHours += (project.plannedProduction * project.projectAHT) / 3600;
      acc.actualHours += (project.actualProduction * project.actualAHT) / 3600;
      acc.plannedAHT += project.plannedProduction * project.projectAHT;
      acc.actualAHT += project.actualProduction * project.actualAHT;
      return acc;
    },
    {
      planned: 0,
      actual: 0,
      plannedHours: 0,
      actualHours: 0,
      plannedAHT: 0,
      actualAHT: 0,
    },
  );
}

export function weightedAHT(projects: Project[]): {
  expected: number;
  actual: number;
} {
  const sum = totals(projects);
  return {
    expected: sum.planned ? sum.plannedAHT / sum.planned : 0,
    actual: sum.actual ? sum.actualAHT / sum.actual : 0,
  };
}

function scheduleFraction(project: Project, atIso: string): number {
  if (atIso <= project.startDate) return 0;
  const total = workingDaysBetween(project.startDate, project.endDate);
  if (total <= 0) return 1;
  const elapsed = workingDaysBetween(project.startDate, atIso);
  return clamp(elapsed / total, 0, 1);
}

function cumulativeProduction(project: Project, atIso: string): number {
  if (atIso >= DATA_AS_OF_ISO) return project.actualProduction;
  if (atIso <= project.startDate) return 0;
  const nowFraction = scheduleFraction(project, DATA_AS_OF_ISO);
  const thenFraction = scheduleFraction(project, atIso);
  if (nowFraction <= 0) return 0;
  const variance = (project.actualProduction / project.plannedProduction) - nowFraction;
  const exponent = 1 + Math.max(0, -variance) * 2.2 - Math.max(0, variance) * 0.6;
  const share = Math.pow(clamp(thenFraction / nowFraction, 0, 1), exponent);
  return Math.round(project.actualProduction * share);
}

function projectedCompletion(project: Project, asOf: string): {
  iso: string;
  delayDays: number;
} {
  const elapsed = Math.max(1, workingDaysBetween(project.startDate, asOf));
  const rate = project.actualProduction / elapsed;
  const remaining = Math.max(0, project.plannedProduction - project.actualProduction);
  if (rate <= 0) return { iso: project.eta, delayDays: diffDays(project.eta, asOf) };
  const workDaysNeeded = remaining / rate;
  const calendarDays = Math.ceil(workDaysNeeded * (7 / 5));
  const projected = addDays(asOf, calendarDays);
  return {
    iso: projected,
    delayDays: Math.max(0, diffDays(project.eta, projected)),
  };
}

function ragFor(
  scheduleVariance: number,
  delayDays: number,
  productivityVariance: number,
): RagStatus {
  if (scheduleVariance <= -0.1 || delayDays >= 10) return "delayed";
  if (
    scheduleVariance <= -0.03 ||
    delayDays >= 4 ||
    (productivityVariance > 0.08 && scheduleVariance <= -0.01)
  ) {
    return "at_risk";
  }
  return "on_track";
}

export const RAG_LABEL: Record<RagStatus, string> = {
  on_track: "On track",
  at_risk: "At risk",
  delayed: "Delayed",
};

/* -------------------------------------------------------------- project KPIs */

export function computeProjectMetrics(
  project: Project,
  employees: Employee[],
  asOf: string,
  assumptions: CapacityAssumptions = DEFAULT_CAPACITY_ASSUMPTIONS,
): ProjectMetrics {
  const team = employees.filter(
    (employee) => employee.currentProjectId === project.id && !employee.managerRole,
  );
  const fteHeadcount = team.filter((employee) => employee.employmentType === "FTE").length;
  const contractHeadcount = team.filter(
    (employee) => employee.employmentType === "Contract",
  ).length;
  const allocatedFte =
    fteHeadcount + contractHeadcount * assumptions.contractFteFactor;

  const plannedProgress = scheduleFraction(project, asOf);
  const actualProgress = clamp(
    project.plannedProduction ? project.actualProduction / project.plannedProduction : 0,
    0,
    1.2,
  );
  const scheduleVariance = actualProgress - plannedProgress;
  const productivityVariance =
    project.projectAHT ? (project.actualAHT - project.projectAHT) / project.projectAHT : 0;
  const completion = projectedCompletion(project, asOf);
  const remainingUnits = Math.max(0, project.plannedProduction - project.actualProduction);
  const rag = ragFor(scheduleVariance, completion.delayDays, productivityVariance);

  const riskIndicators: ProjectMetrics["riskIndicators"] = [];
  if (completion.delayDays >= 4) {
    riskIndicators.push({
      id: "eta",
      label: `ETA forecast +${completion.delayDays}d`,
      severity: completion.delayDays >= 10 ? "critical" : "high",
    });
  }
  if (productivityVariance > assumptions.ahtTolerance) {
    riskIndicators.push({
      id: "aht",
      label: `AHT ${(productivityVariance * 100).toFixed(0)}% above plan`,
      severity: productivityVariance > 0.15 ? "high" : "medium",
    });
  }
  if (scheduleVariance < -0.03) {
    riskIndicators.push({
      id: "variance",
      label: `${(scheduleVariance * 100).toFixed(1)}% behind schedule`,
      severity: scheduleVariance < -0.1 ? "critical" : "medium",
    });
  }
  const missedMilestones = project.milestones.filter(
    (milestone) => milestone.status === "missed",
  );
  if (missedMilestones.length > 0) {
    riskIndicators.push({
      id: "milestone",
      label: `${missedMilestones.length} milestone${missedMilestones.length > 1 ? "s" : ""} missed`,
      severity: "high",
    });
  }
  if (team.length === 0) {
    riskIndicators.push({ id: "staffing", label: "No production staffing", severity: "critical" });
  }

  return {
    projectId: project.id,
    plannedProgress,
    actualProgress: clamp(actualProgress, 0, 1),
    scheduleVariance,
    remainingUnits,
    projectedCompletion: completion.iso,
    delayDays: completion.delayDays,
    productivityVariance,
    fteHeadcount,
    contractHeadcount,
    totalHeadcount: team.length,
    allocatedFte: Number(allocatedFte.toFixed(2)),
    utilization: team.length ? clamp(allocatedFte / team.length, 0, 1) : 0,
    rag,
    riskIndicators,
    lastUpdated: project.lastUpdated,
  };
}

/* ---------------------------------------------------------------- capacity */

export function computeCapacityPlan(
  project: Project,
  metrics: ProjectMetrics,
  asOf: string,
  assumptions: CapacityAssumptions = DEFAULT_CAPACITY_ASSUMPTIONS,
): CapacityPlan {
  const workingDaysLeft = workingDaysBetween(asOf, project.eta);
  const daysLeft = Math.max(0, workingDaysLeft);
  const requiredHours = (metrics.remainingUnits * project.actualAHT) / 3600;
  const productiveHoursPerFte = daysLeft * assumptions.hoursPerDay * assumptions.targetUtilization;
  const requiredFte = productiveHoursPerFte > 0 ? requiredHours / productiveHoursPerFte : 0;
  const availableHours = productiveHoursPerFte * metrics.allocatedFte;
  const capacityGap = requiredFte - metrics.allocatedFte;
  const deficitHours = Math.max(0, requiredHours - availableHours);
  const surplusHours = Math.max(0, availableHours - requiredHours);

  let recommendation: CapacityPlan["recommendation"] = "maintain";
  if (daysLeft <= 5) {
    recommendation = "investigate";
  } else if (capacityGap > assumptions.addThreshold) {
    recommendation = "add";
  } else if (capacityGap < -assumptions.reduceThreshold) {
    recommendation = "reduce";
  } else if (Math.abs(capacityGap) > 0.5) {
    recommendation = "investigate";
  }

  const addFte = Math.max(0, Math.ceil(capacityGap));
  const reduceFte = Math.max(0, Math.floor(-capacityGap));
  const rationale =
    recommendation === "add"
      ? `${formatNumber(metrics.remainingUnits, true)} units remain at ${formatAHT(project.actualAHT)} each. ${formatHours(requiredHours)} of effort is needed across ${daysLeft} working days, but ${metrics.allocatedFte.toFixed(1)} weighted FTE can deliver only ${formatHours(availableHours)} at ${Math.round(assumptions.targetUtilization * 100)}% target utilisation. Add ${addFte} FTE${addFte === 1 ? "" : "s"} (${deficitHours > 0 ? formatHours(deficitHours) + " deficit" : "capacity gap"}).`
      : recommendation === "reduce"
        ? `The pod has ${formatHours(surplusHours)} of surplus capacity before ${formatDate(project.eta)}. ${metrics.allocatedFte.toFixed(1)} weighted FTE exceed the ${requiredFte.toFixed(1)} required. Release ${reduceFte} FTE${reduceFte === 1 ? "" : "s"} or redeploy to a deficit project.`
        : recommendation === "investigate"
          ? `Required and allocated capacity are close (${requiredFte.toFixed(1)} vs ${metrics.allocatedFte.toFixed(1)} FTE), but the ${daysLeft}-day runway and ${formatAHT(project.actualAHT)} AHT make the outcome sensitive to absence and volume spikes. Review daily output before changing headcount.`
          : `Allocated capacity of ${metrics.allocatedFte.toFixed(1)} weighted FTE is within ${assumptions.addThreshold} FTE of the ${requiredFte.toFixed(1)} required. Maintain the pod and protect the ${Math.round(assumptions.targetUtilization * 100)}% utilisation target.`;

  const gapPressure = clamp(Math.abs(capacityGap) / 8, 0, 1);
  const runwayPressure = clamp(1 - daysLeft / 90, 0, 1);
  const ahtPressure = clamp(Math.abs(metrics.productivityVariance) / 0.25, 0, 1);
  const confidence = Math.round(
    clamp(96 - gapPressure * 18 - runwayPressure * 14 - ahtPressure * 12, 52, 97),
  );

  return {
    projectId: project.id,
    remainingUnits: metrics.remainingUnits,
    remainingHours: Number(requiredHours.toFixed(1)),
    workingDaysLeft: daysLeft,
    requiredFte: Number(requiredFte.toFixed(2)),
    allocatedFte: metrics.allocatedFte,
    availableHours: Number(availableHours.toFixed(1)),
    allocatedHours: Number(availableHours.toFixed(1)),
    requiredHours: Number(requiredHours.toFixed(1)),
    deficitHours: Number(deficitHours.toFixed(1)),
    surplusHours: Number(surplusHours.toFixed(1)),
    capacityGap: Number(capacityGap.toFixed(2)),
    recommendation,
    rationale,
    confidence,
  };
}

/* --------------------------------------------------------------- dashboard */

export function computeSummary(
  projects: Project[],
  employees: Employee[],
  metrics: ProjectMetrics[],
  assumptions: CapacityAssumptions = DEFAULT_CAPACITY_ASSUMPTIONS,
): DashboardSummary {
  const active = projects.filter((project) => project.actualProduction < project.plannedProduction);
  const sum = totals(active);
  // Central workforce classification: Audit Team / Manager => Support Staff.
  const supportProjects = new Set(["audit team", "manager"]);
  const normProj = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const isSupportStaff = (employee: Employee) => supportProjects.has(normProj(employee.lob || (employee as unknown as { currentProject?: string }).currentProject || ""));
  const supportStaffHeadcount = employees.filter((employee) => isSupportStaff(employee)).length;
  const deliveryEmployees = employees.filter((employee) => !isSupportStaff(employee));
  const fteHeadcount = deliveryEmployees.filter((employee) => employee.employmentType === "FTE").length;
  const contractHeadcount = deliveryEmployees.filter((employee) => employee.employmentType === "Contract").length;
  const otherHeadcount = deliveryEmployees.filter(
    (employee) => employee.employmentType !== "FTE" && employee.employmentType !== "Contract",
  ).length;
  const inactiveEmployees = employees.filter(
    (employee) =>
      String(employee.employmentLifecycle ?? "ACTIVE").toUpperCase() === "EXITED" ||
      employmentEnded(
        employee.firstLwd ?? employee.firstLwdRaw,
        employee.secondLwd ?? employee.secondLwdRaw,
        employee.thirdLwd ?? employee.thirdLwdRaw,
        employee.employmentEndDate,
      ),
  ).length;
  const activeEmployees = employees.length - inactiveEmployees;
  const totalAllocation = employees.reduce(
    (acc, employee) => acc + employee.allocationPercent,
    0,
  );
  const overallUtilization = employees.length
    ? totalAllocation / (employees.length * 100)
    : 0;
  const capacityAvailableHours = employees.reduce(
    (acc, employee) => acc + employee.availableCapacityHours,
    0,
  );
  const aht = weightedAHT(active);
  const byRag = metrics.reduce(
    (acc, metric) => {
      acc[metric.rag] += 1;
      return acc;
    },
    { on_track: 0, at_risk: 0, delayed: 0 },
  );

  return {
    totalActiveProjects: active.length,
    totalWorkforce: employees.length,
    fteHeadcount,
    contractHeadcount,
    otherHeadcount,
    supportStaffHeadcount,
    deliveryStaffHeadcount: deliveryEmployees.length,
    activeEmployees,
    inactiveEmployees,
    overallUtilization,
    onTrack: byRag.on_track,
    atRisk: byRag.at_risk,
    delayed: byRag.delayed,
    overallProgress: sum.planned ? sum.actual / sum.planned : 0,
    capacityAvailableFte: Number(
      (capacityAvailableHours / (40 * assumptions.contractFteFactor)).toFixed(1),
    ),
    capacityAvailableHours: Number(capacityAvailableHours.toFixed(0)),
    allocatedHeadcount: employees.filter((employee) => employee.allocationPercent > 0).length,
    availableHeadcount: employees.filter((employee) => employee.allocationPercent === 0).length,
    plannedHours: Number(sum.plannedHours.toFixed(0)),
    actualHours: Number(sum.actualHours.toFixed(0)),
    expectedAHT: Number(aht.expected.toFixed(0)),
    actualAHT: Number(aht.actual.toFixed(0)),
  };
}

/* ---------------------------------------------------------------- filtering */

export function filterData(
  projects: Project[],
  employees: Employee[],
  filters: DashboardFilters,
) {
  const query = filters.search.trim().toLowerCase();
  const projectIdsFromDesignation =
    filters.designation === "all"
      ? null
      : new Set(
          employees
            .filter((employee) => employee.designation === filters.designation)
            .map((employee) => employee.currentProjectId)
            .filter((id): id is string => Boolean(id)),
        );

  const employeeMatches = query
    ? new Set(
        employees
          .filter((employee) =>
            `${employee.name} ${employee.email} ${employee.designation}`
              .toLowerCase()
              .includes(query),
          )
          .map((employee) => employee.currentProjectId)
          .filter((id): id is string => Boolean(id)),
      )
    : new Set<string>();

  const matchedProjects = projects.filter((project) => {
    if (filters.projectId !== "all" && project.id !== filters.projectId) return false;
    if (filters.managerId !== "all") {
      const managers = [
        project.managerId,
        project.assistantManagerId,
        project.operationsManagerId,
        project.seniorManagerId,
      ];
      if (!managers.includes(filters.managerId)) return false;
    }
    if (projectIdsFromDesignation && !projectIdsFromDesignation.has(project.id)) return false;
    if (query) {
      const managerNames = [
        project.managerId,
        project.assistantManagerId,
        project.operationsManagerId,
        project.seniorManagerId,
      ]
        .map((id) => employees.find((employee) => employee.id === id)?.name ?? "")
        .join(" ");
      const haystack =
        `${project.name} ${project.client} ${project.code} ${project.businessUnit} ${managerNames}`.toLowerCase();
      if (!haystack.includes(query) && !employeeMatches.has(project.id)) return false;
    }
    return true;
  });

  const projectSet = new Set(matchedProjects.map((project) => project.id));
  const matchedEmployees = employees.filter((employee) => {
    if (filters.designation !== "all" && employee.designation !== filters.designation) {
      return false;
    }
    if (
      filters.employmentType !== "all" &&
      employee.employmentType !== filters.employmentType
    ) {
      return false;
    }
    if (filters.managerId !== "all" && employee.managerId !== filters.managerId) {
      return false;
    }
    if (filters.projectId !== "all") {
      if (
        employee.currentProjectId !== filters.projectId &&
        employee.previousProjectId !== filters.projectId
      ) {
        return false;
      }
    }
    if (query && filters.projectId === "all") {
      const haystack = `${employee.name} ${employee.designation} ${employee.email} ${employee.location}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });

  return {
    projects: matchedProjects,
    employees:
      filters.projectId === "all" && filters.managerId === "all" && filters.designation === "all"
        ? matchedEmployees
        : matchedEmployees.filter(
            (employee) =>
              !employee.currentProjectId || projectSet.has(employee.currentProjectId) || filterKeepsBench(employee),
          ),
    projectSet,
  };
}

function filterKeepsBench(employee: Employee): boolean {
  return employee.currentProjectId === null && employee.status === "Available";
}

/* ------------------------------------------------------------------- alerts */

export function computeAlerts(
  projects: Project[],
  metrics: ProjectMetrics[],
  plans: CapacityPlan[],
  asOf: string,
): Alert[] {
  const alerts: Alert[] = [];
  const planMap = new Map(plans.map((plan) => [plan.projectId, plan]));
  const metricsMap = new Map(metrics.map((metric) => [metric.projectId, metric]));

  projects.forEach((project) => {
    const metric = metricsMap.get(project.id);
    const plan = planMap.get(project.id);
    if (!metric || !plan) return;

    const owner =
      project.managerId === "FKL-001"
        ? "Ananya Rao"
        : project.managerId === "FKL-002"
          ? "Kabir Menon"
          : "Nisha Verma";

    if (metric.rag === "delayed") {
      const critical = metric.delayDays >= 10 || metric.scheduleVariance <= -0.14;
      alerts.push({
        id: `alert-eta-${project.id}`,
        projectId: project.id,
        severity: critical ? "critical" : "high",
        category: "eta_risk",
        title: `${project.code} ETA is forecast ${metric.delayDays} days late`,
        description: `At the current run rate the project completes ${formatDate(metric.projectedCompletion)} against an ETA of ${formatDate(project.eta)}. Actual progress is ${(metric.actualProgress * 100).toFixed(0)}% versus ${(metric.plannedProgress * 100).toFixed(0)}% planned.`,
        detectedAt: `${asOf}T06:30:00+05:30`,
        owner,
        metric: `+${metric.delayDays} days`,
        threshold: "ETA breach > 3 days",
        recommendedAction:
          "Approve a recovery plan with daily production targets, re-check the AHT drivers, and confirm whether overtime or a redeployment is required.",
        status: "open",
        history: [
          {
            id: "ev-1",
            at: `${asOf}T06:30:00+05:30`,
            actor: "HAN DIGITAL Signal Engine",
            action: "Detected",
            note: "Breach identified during the 06:30 portfolio sweep.",
          },
        ],
      });
    }

    if (plan.recommendation === "add" && plan.capacityGap >= 1.5) {
      alerts.push({
        id: `alert-cap-${project.id}`,
        projectId: project.id,
        severity: plan.capacityGap >= 5 ? "critical" : "high",
        category: "headcount_shortage",
        title: `${project.code} needs ${Math.ceil(plan.capacityGap)} more FTE`,
        description: `${formatHours(plan.requiredHours)} of remaining effort across ${plan.workingDaysLeft} working days requires ${plan.requiredFte.toFixed(1)} FTE; ${plan.allocatedFte.toFixed(1)} are allocated.`,
        detectedAt: `${asOf}T06:35:00+05:30`,
        owner,
        metric: `${plan.capacityGap.toFixed(1)} FTE gap`,
        threshold: "Capacity gap > 1.2 FTE",
        recommendedAction: plan.rationale,
        status: "open",
        history: [
          {
            id: "ev-1",
            at: `${asOf}T06:35:00+05:30`,
            actor: "HAN DIGITAL Capacity Engine",
            action: "Detected",
            note: "Derived from remaining effort and productive days to ETA.",
          },
        ],
      });
    }

    if (metric.productivityVariance > 0.08 && metric.rag !== "delayed") {
      alerts.push({
        id: `alert-aht-${project.id}`,
        projectId: project.id,
        severity: metric.productivityVariance > 0.15 ? "high" : "medium",
        category: "aht_threshold",
        title: `${project.code} AHT is ${(metric.productivityVariance * 100).toFixed(0)}% above plan`,
        description: `Actual AHT is ${formatAHT(project.actualAHT)} against a planned ${formatAHT(project.projectAHT)}. The variance adds ${formatHours((project.actualProduction * Math.max(0, project.actualAHT - project.projectAHT)) / 3600)} of effort.`,
        detectedAt: `${asOf}T06:20:00+05:30`,
        owner,
        metric: formatAHT(project.actualAHT),
        threshold: `≤ ${formatAHT(project.projectAHT * 1.08)}`,
        recommendedAction:
          "Run a coaching huddle on the top two handle-time drivers and review tooling or knowledge-base friction before the next volume wave.",
        status: "open",
        history: [
          {
            id: "ev-1",
            at: `${asOf}T06:20:00+05:30`,
            actor: "HAN DIGITAL Quality Engine",
            action: "Detected",
            note: "Sustained AHT variance above the 8% tolerance.",
          },
        ],
      });
    }

    if (plan.recommendation === "reduce" && plan.capacityGap <= -1.2) {
      alerts.push({
        id: `alert-surplus-${project.id}`,
        projectId: project.id,
        severity: "medium",
        category: "excess_capacity",
        title: `${project.code} has ${Math.abs(Math.floor(plan.capacityGap))} FTE of surplus capacity`,
        description: `${formatHours(plan.surplusHours)} of productive capacity is unassigned before the project ETA. Demand is covered by ${plan.requiredFte.toFixed(1)} FTE.`,
        detectedAt: `${asOf}T06:40:00+05:30`,
        owner,
        metric: `${Math.abs(plan.capacityGap).toFixed(1)} FTE surplus`,
        threshold: "Surplus > 1.2 FTE",
        recommendedAction:
          "Redeploy the surplus to a deficit project or release contract capacity at the next billing checkpoint.",
        status: "open",
        history: [
          {
            id: "ev-1",
            at: `${asOf}T06:40:00+05:30`,
            actor: "HAN DIGITAL Capacity Engine",
            action: "Detected",
            note: "Demand coverage exceeds the target utilisation band.",
          },
        ],
      });
    }

    if (metric.rag === "at_risk" && metric.scheduleVariance <= -0.03 && metric.delayDays < 10) {
      alerts.push({
        id: `alert-progress-${project.id}`,
        projectId: project.id,
        severity: "high",
        category: "progress_behind",
        title: `${project.code} is ${Math.abs(metric.scheduleVariance * 100).toFixed(1)}% behind plan`,
        description: `Actual progress is ${(metric.actualProgress * 100).toFixed(0)}% versus ${(metric.plannedProgress * 100).toFixed(0)}% planned. The projected completion is ${formatDate(metric.projectedCompletion)}.`,
        detectedAt: `${asOf}T06:25:00+05:30`,
        owner,
        metric: `${(metric.scheduleVariance * 100).toFixed(1)}%`,
        threshold: "Variance < -3%",
        recommendedAction:
          "Recover at least one point of progress this week through targeted overtime and a milestone checkpoint with the client.",
        status: "open",
        history: [
          {
            id: "ev-1",
            at: `${asOf}T06:25:00+05:30`,
            actor: "HAN DIGITAL Signal Engine",
            action: "Detected",
            note: "Schedule variance crossed the at-risk threshold.",
          },
        ],
      });
    }

    const daysStale = diffDays(project.lastUpdated.slice(0, 10), asOf);
    if (daysStale >= 3) {
      alerts.push({
        id: `alert-stale-${project.id}`,
        projectId: project.id,
        severity: "low",
        category: "missing_update",
        title: `${project.code} has not been updated for ${daysStale} days`,
        description: `The last production update was ${formatDate(project.lastUpdated.slice(0, 10))}. Forecasts and capacity recommendations use stale actuals.`,
        detectedAt: `${asOf}T06:45:00+05:30`,
        owner,
        metric: `${daysStale} days`,
        threshold: "No update > 2 days",
        recommendedAction:
          "Ask the project manager to post the daily production file before the next capacity sweep.",
        status: "open",
        history: [
          {
            id: "ev-1",
            at: `${asOf}T06:45:00+05:30`,
            actor: "HAN DIGITAL Data Quality",
            action: "Detected",
            note: "Production data freshness threshold breached.",
          },
        ],
      });
    }

    if (project.milestones.some((milestone) => milestone.status === "missed")) {
      const missed = project.milestones.find((milestone) => milestone.status === "missed")!;
      alerts.push({
        id: `alert-milestone-${project.id}`,
        projectId: project.id,
        severity: "high",
        category: "operational",
        title: `${project.code} missed “${missed.name}”`,
        description: `The milestone was due ${formatDate(missed.dueDate)} and reached ${(missed.progress * 100).toFixed(0)}% completion. The downstream plan has been re-baselined.`,
        detectedAt: `${addDays(missed.dueDate, 1)}T09:00:00+05:30`,
        owner,
        metric: `${(missed.progress * 100).toFixed(0)}% complete`,
        threshold: "Milestone due date",
        recommendedAction:
          "Confirm the recovery date with the client and update the dependent milestone dates in the delivery plan.",
        status: "acknowledged",
        history: [
          {
            id: "ev-1",
            at: `${addDays(missed.dueDate, 1)}T09:00:00+05:30`,
            actor: "HAN DIGITAL Signal Engine",
            action: "Detected",
          },
          {
            id: "ev-2",
            at: `${addDays(missed.dueDate, 2)}T11:15:00+05:30`,
            actor: owner,
            action: "Acknowledged",
            note: "Recovery plan under review with the client.",
          },
        ],
      });
    }
  });

  const severityRank: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  return alerts.sort((a, b) => {
    const bySeverity = severityRank[a.severity] - severityRank[b.severity];
    if (bySeverity !== 0) return bySeverity;
    return b.detectedAt.localeCompare(a.detectedAt);
  });
}

/* ------------------------------------------------------------------ series */

export function progressSeries(
  projects: Project[],
  granularity: "weekly" | "monthly" | "quarterly",
  asOf: string,
): ProgressSeriesPoint[] {
  const count = granularity === "weekly" ? 12 : granularity === "monthly" ? 12 : 8;
  const ends = periodEnds(granularity, count, asOf);
  const totalPlanned = projects.reduce((acc, project) => acc + project.plannedProduction, 0);
  const totalActual = projects.reduce((acc, project) => acc + project.actualProduction, 0);

  return ends.map((periodEnd) => {
    let planned = 0;
    let actual = 0;
    projects.forEach((project) => {
      planned += project.plannedProduction * scheduleFraction(project, periodEnd);
      actual += cumulativeProduction(project, periodEnd);
    });
    return {
      label:
        granularity === "weekly"
          ? `W${weekNumber(periodEnd)}`
          : granularity === "monthly"
            ? formatMonth(periodEnd)
            : `Q${Math.floor(new Date(`${periodEnd}T00:00:00Z`).getUTCMonth() / 3) + 1} ${String(new Date(`${periodEnd}T00:00:00Z`).getUTCFullYear()).slice(2)}`,
      periodEnd,
      planned: Math.round(planned),
      actual: Math.round(actual),
      remaining: Math.max(0, Math.round(totalPlanned - actual)),
      plannedPct: totalPlanned ? planned / totalPlanned : 0,
      actualPct: totalActual ? actual / totalPlanned : 0,
    };
  });
}

function weekNumber(iso: string): number {
  const date = new Date(`${iso}T00:00:00Z`);
  const start = Date.UTC(date.getUTCFullYear(), 0, 1);
  return Math.ceil(((date.getTime() - start) / DAY_MS + 1) / 7);
}

export function productivitySeries(
  projects: Project[],
  employees: Employee[],
  granularity: "weekly" | "monthly" | "quarterly",
  asOf: string,
): ProductivitySeriesPoint[] {
  const count = granularity === "weekly" ? 12 : granularity === "monthly" ? 12 : 8;
  const ends = periodEnds(granularity, count, asOf);
  const totalAllocation = employees.reduce(
    (acc, employee) => acc + employee.allocationPercent,
    0,
  );
  const productiveFte = totalAllocation / 100;
  const daysPerPeriod = granularity === "weekly" ? 5 : granularity === "monthly" ? 21 : 63;
  const capacityHours = productiveFte * daysPerPeriod * 8;

  return ends.map((periodEnd, index) => {
    const previousEnd =
      index === 0
        ? granularity === "weekly"
          ? addDays(ends[0], -7)
          : granularity === "monthly"
            ? addDays(ends[0], -30)
            : addDays(ends[0], -91)
        : ends[index - 1];

    let plannedUnits = 0;
    let actualUnits = 0;
    let plannedAHTWeighted = 0;
    let actualAHTWeighted = 0;
    projects.forEach((project) => {
      const planned =
        project.plannedProduction * scheduleFraction(project, periodEnd) -
        project.plannedProduction * scheduleFraction(project, previousEnd);
      const actual =
        cumulativeProduction(project, periodEnd) - cumulativeProduction(project, previousEnd);
      plannedUnits += Math.max(0, planned);
      actualUnits += Math.max(0, actual);
      plannedAHTWeighted += Math.max(0, planned) * project.projectAHT;
      const learning = 1 + (index - count + 1) * 0.0035;
      actualAHTWeighted += Math.max(0, actual) * project.actualAHT * learning;
    });

    const plannedAHT = plannedUnits ? plannedAHTWeighted / plannedUnits : 0;
    const actualAHT = actualUnits ? actualAHTWeighted / actualUnits : 0;
    const plannedHours = (plannedUnits * plannedAHT) / 3600;
    const actualHours = (actualUnits * actualAHT) / 3600;
    const utilization = clamp(
      capacityHours > 0 ? actualHours / capacityHours : 0,
      0.45,
      1.08,
    );

    return {
      label:
        granularity === "weekly"
          ? `W${weekNumber(periodEnd)}`
          : granularity === "monthly"
            ? formatMonth(periodEnd)
            : `Q${Math.floor(new Date(`${periodEnd}T00:00:00Z`).getUTCMonth() / 3) + 1} ${String(new Date(`${periodEnd}T00:00:00Z`).getUTCFullYear()).slice(2)}`,
      periodEnd,
      plannedHours: Number(plannedHours.toFixed(0)),
      actualHours: Number(actualHours.toFixed(0)),
      expectedAHT: Number(plannedAHT.toFixed(0)),
      actualAHT: Number(actualAHT.toFixed(0)),
      utilization,
    };
  });
}

export function designationStats(employees: Employee[]): DesignationStat[] {
  const groups = new Map<string, Employee[]>();
  employees.forEach((employee) => {
    const des = (employee.designation || "").trim();
    const key = des || "Unassigned";
    const list = groups.get(key) ?? [];
    list.push(employee);
    groups.set(key, list);
  });

  return [...groups.entries()]
    .map(([designation, people]) => {
      const allocated = people.filter((person) => person.allocationPercent > 0).length;
      const available = people.filter((person) => person.allocationPercent === 0).length;
      const totalAllocation = people.reduce((acc, person) => acc + person.allocationPercent, 0);
      const withAHT = people.filter((person) => person.actualAHT > 0 && person.expectedAHT > 0);
      const expected = withAHT.reduce((acc, person) => acc + person.expectedAHT, 0);
      const actual = withAHT.reduce((acc, person) => acc + person.actualAHT, 0);
      return {
        designation,
        headcount: people.length,
        fte: people.filter((person) => person.employmentType === "FTE").length,
        contract: people.filter((person) => person.employmentType === "Contract").length,
        other: people.filter((person) => person.employmentType !== "FTE" && person.employmentType !== "Contract").length,
        allocated,
        available,
        avgAllocation: people.length ? totalAllocation / people.length / 100 : 0,
        ahtEfficiency: actual > 0 ? expected / actual : 1,
      };
    })
    .sort((a, b) => b.headcount - a.headcount);
}

export const DESIGNATION_MIX_ORDER = [
  "Associate",
  "Sr. Associate",
  "SME",
  "Quality",
  "Team Lead",
  "Trainer",
  "Asst Manager",
  "Sr Manager",
  "Ops Manager",
] as const;

function normalizeDesignationKey(raw: string): string {
  const s = (raw || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!s) return "Unassigned";
  const compact = s.replace(/[^a-z0-9]+/g, "");
  if (s === "associate") return "Associate";
  if (s === "sr associate" || s === "senior associate" || s === "sr. associate" || compact === "srassociate" || compact === "seniorassociate") return "Sr. Associate";
  if (s === "sme" || s === "subject matter expert") return "SME";
  if (s === "quality" || s === "quality analyst" || s === "qa" || compact === "qualityanalyst") return "Quality";
  if (s === "team lead" || s === "tl" || compact === "teamlead") return "Team Lead";
  if (s === "trainer") return "Trainer";
  if (s === "asst manager" || s === "assistant manager" || s === "asst. manager" || compact === "asstmanager" || compact === "assistantmanager") return "Asst Manager";
  if (s === "sr manager" || s === "senior manager" || s === "sr. manager" || compact === "srmanager" || compact === "seniormanager") return "Sr Manager";
  if (s === "ops manager" || s === "operations manager" || s === "operation manager" || compact === "opsmanager" || compact === "operationsmanager") return "Ops Manager";
  return "Unassigned";
}

export function targetDesignationBreakdown(employees: Employee[]): { items: { designation: string; headcount: number; percent: number }[]; total: number } {
  const counts: Record<string, number> = {};
  for (const d of DESIGNATION_MIX_ORDER) counts[d] = 0;
  counts["Unassigned"] = 0;

  employees.forEach((e) => {
    const key = normalizeDesignationKey(e.designation || "");
    counts[key] = (counts[key] || 0) + 1;
  });
  const total = employees.length;
  const items = [
    ...DESIGNATION_MIX_ORDER.map((designation) => ({ designation, headcount: counts[designation] || 0 })),
    ...(counts["Unassigned"] > 0 ? [{ designation: "Unassigned", headcount: counts["Unassigned"] }] : []),
  ].map((it) => ({
    ...it,
    percent: total > 0 ? it.headcount / total : 0,
  }));
  return { items, total };
}

export function buildHeatmap(
  projects: Project[],
  employees: Employee[],
  weeks = 8,
): HeatmapCell[] {
  const projectMap = new Map(projects.map((project) => [project.id, project]));
  const production = employees
    .filter((employee) => employee.currentProjectId && !employee.managerRole)
    .slice(0, 14);
  const cells: HeatmapCell[] = [];
  const weekEnds = periodEnds("weekly", weeks, DATA_AS_OF_ISO);

  production.forEach((employee, employeeIndex) => {
    const project = projectMap.get(employee.currentProjectId ?? "");
    const base = project ? project.projectAHT / employee.actualAHT - 1 : 0;
    weekEnds.forEach((weekEnd, weekIndex) => {
      const wave = Math.sin((employeeIndex + 1) * 1.7 + weekIndex * 0.9) * 7.5;
      const drift = (weekIndex - weeks + 1) * 0.4;
      const variance = clamp((base * 100 + wave + drift) * (employee.allocationPercent / 100), -18, 18);
      cells.push({
        employeeId: employee.id,
        employeeName: employee.name,
        weekLabel: `W${weekNumber(weekEnd)}`,
        variance: Number(variance.toFixed(1)),
      });
    });
  });

  return cells;
}

/* ----------------------------------------------------------- UI helpers for alerts */

export const SEVERITY_RANK: Record<Severity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

export function openAlertCount(alerts: Alert[]): number {
  return alerts.filter((alert) => alert.status !== "resolved").length;
}

export function alertProjectName(projects: Project[], projectId: string): string {
  return projects.find((project) => project.id === projectId)?.name ?? "Unassigned";
}

export function movementHours(movement: EmployeeMovement): number {
  return Math.abs(movement.allocationAfter - movement.allocationBefore);
}
