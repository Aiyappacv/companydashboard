import type {
  AlertCategory,
  CapacityAssumptions,
  DemoSnapshot,
  Designation,
  Employee,
  EmployeeMovement,
  EmploymentType,
  ManagerRole,
  Milestone,
  NotificationSettings,
  Project,
  ProjectAssignment,
  ProjectManager,
  ProjectPhase,
  ProjectPhaseName,
  WorkType,
} from "@/types";
import { DATA_AS_OF_ISO, DATA_AS_OF_TIME, addDays, diffDays } from "@/lib/utils/date";

/* --------------------------------------------------------------- constants */

export const COMPANY = {
  name: "HAN DIGITAL",
  shortName: "HAN DIGITAL",
  tagline: "Operations Command",
  location: "Bengaluru · Pune · Kochi",
  website: "handigital.com",
};

export const DEFAULT_CAPACITY_ASSUMPTIONS: CapacityAssumptions = {
  hoursPerDay: 8,
  targetUtilization: 0.85,
  contractFteFactor: 0.85,
  addThreshold: 1.2,
  reduceThreshold: 1.2,
  ahtTolerance: 0.08,
};

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  companyEmail: "ops-alerts@handigital.com",
  enabledCategories: [
    "eta_risk",
    "headcount_shortage",
    "excess_capacity",
    "aht_threshold",
    "progress_behind",
    "utilization",
    "operational",
  ],
  minimumSeverity: "high",
  frequency: "immediate",
  escalationAfterMinutes: 30,
  escalationRecipients:
    "ananya.rao@handigital.com, rahul.desai@handigital.com",
  includeProjectDetails: true,
  sendCriticalImmediately: true,
  quietHoursEnabled: true,
  quietHoursStart: "22:00",
  quietHoursEnd: "07:00",
};

export const ALERT_CATEGORY_LABELS: Record<AlertCategory, string> = {
  eta_risk: "ETA risk",
  headcount_shortage: "Headcount shortage",
  excess_capacity: "Excess capacity",
  aht_threshold: "AHT threshold",
  progress_behind: "Progress behind plan",
  utilization: "Utilization variance",
  missing_update: "Missing update",
  operational: "Operational issue",
};

/* ----------------------------------------------------------------- people */

const LEADERSHIP: {
  id: string;
  name: string;
  role: ManagerRole;
  designation: Designation;
  tint: string;
}[] = [
  { id: "FKL-001", name: "Ananya Rao", role: "PM", designation: "Project Manager", tint: "#c8e7d3" },
  { id: "FKL-002", name: "Kabir Menon", role: "PM", designation: "Project Manager", tint: "#f3ddb7" },
  { id: "FKL-003", name: "Nisha Verma", role: "PM", designation: "Project Manager", tint: "#d6ddf6" },
  { id: "FKL-004", name: "Vikram Shah", role: "AM", designation: "AM", tint: "#f4cdc9" },
  { id: "FKL-005", name: "Pooja Nair", role: "AM", designation: "AM", tint: "#d8ecdf" },
  { id: "FKL-006", name: "Meera Iyer", role: "OM", designation: "OM", tint: "#ead9f4" },
  { id: "FKL-007", name: "Arjun Kulkarni", role: "OM", designation: "OM", tint: "#cfe9ef" },
  { id: "FKL-008", name: "Rahul Desai", role: "SM", designation: "SM", tint: "#e8e3cd" },
];

const FIRST_NAMES = [
  "Aarav", "Aditi", "Aisha", "Arjun", "Bhavna", "Chaitanya", "Devika", "Dhruv",
  "Esha", "Farhan", "Gauri", "Harish", "Ishita", "Jatin", "Kavya", "Karan",
  "Leela", "Madhav", "Meghna", "Naveen", "Nikita", "Omkar", "Pallavi", "Pranav",
  "Priya", "Rohan", "Riya", "Sahil", "Sakshi", "Sameer", "Shreya", "Siddharth",
  "Sneha", "Tanvi", "Tarun", "Uma", "Varun", "Vedika", "Yash", "Zoya",
];

const SURNAME_BANKS = [
  ["Sharma", "Patel", "Rao", "Menon", "Nair", "Iyer", "Reddy", "Gupta", "Joshi", "Mehta"],
  ["Kulkarni", "Desai", "Bhat", "Pillai", "Verma", "Agarwal", "Singh", "Kapoor", "Shah", "Ghosh"],
  ["Banerjee", "Chatterjee", "Mukherjee", "Das", "Sen", "Bose", "Dutta", "Roy", "Mitra", "Chandra"],
];

const PROJECT_TINTS = ["#c8e7d3", "#f3ddb7", "#d6ddf6", "#f4cdc9"];

const LOCATIONS = ["Bengaluru", "Pune", "Kochi", "Hyderabad", "Remote"];

function makeName(index: number): string {
  const first = FIRST_NAMES[index % FIRST_NAMES.length];
  const bank = SURNAME_BANKS[Math.floor(index / FIRST_NAMES.length) % SURNAME_BANKS.length];
  const surname = bank[index % bank.length];
  return `${first} ${surname}`;
}

function emailFor(name: string): string {
  return `${name.toLowerCase().replace(/\s+/g, ".")}@handigital.com`;
}

const SKILLS: Partial<Record<Designation, string[]>> = {
  Analyst: ["Customer handling", "CRM", "Process adherence"],
  "Senior Analyst": ["Complex queries", "Coaching", "CRM"],
  "Team Lead": ["Team management", "SLA governance", "Coaching"],
  "QA Specialist": ["Quality audit", "Root cause", "Calibration"],
  Trainer: ["Training delivery", "Knowledge base", "Coaching"],
  "Project Manager": ["Delivery governance", "Client management", "P&L"],
  AM: ["Operations", "Capacity planning", "SLA"],
  OM: ["Workforce planning", "Governance", "Client relations"],
  SM: ["Portfolio strategy", "Executive governance", "Risk"],
};

/* --------------------------------------------------------------- projects */

interface MilestoneSeed {
  name: string;
  dueDate: string;
  status: Milestone["status"];
  progress: number;
}

interface ProjectSeed {
  id: string;
  code: string;
  name: string;
  client: string;
  businessUnit: string;
  workType: WorkType;
  priority: Project["priority"];
  managerId: string;
  assistantManagerId: string;
  operationsManagerId: string;
  seniorManagerId: string;
  startDate: string;
  endDate: string;
  eta: string;
  projectAHT: number;
  actualAHT: number;
  plannedProduction: number;
  actualProduction: number;
  lastUpdated: string;
  staffing: { fte: number; contract: number };
  milestones: MilestoneSeed[];
}

const PROJECT_SEEDS: ProjectSeed[] = [
  {
    id: "prj-1042",
    code: "FKL-1042",
    name: "Customer Support — Tier 1",
    client: "Northwind Retail",
    businessUnit: "Customer Experience",
    workType: "Voice",
    priority: "high",
    managerId: "FKL-001",
    assistantManagerId: "FKL-004",
    operationsManagerId: "FKL-006",
    seniorManagerId: "FKL-008",
    startDate: "2026-06-01",
    endDate: "2027-03-31",
    eta: "2027-03-28",
    projectAHT: 420,
    actualAHT: 432,
    plannedProduction: 180_000,
    actualProduction: 112_000,
    lastUpdated: "2026-12-02T08:15:00+05:30",
    staffing: { fte: 11, contract: 4 },
    milestones: [
      { name: "Wave 1 go-live", dueDate: "2026-07-15", status: "complete", progress: 1 },
      { name: "Seasonal ramp", dueDate: "2026-10-15", status: "complete", progress: 1 },
      { name: "Quality audit", dueDate: "2026-12-15", status: "in_progress", progress: 0.65 },
      { name: "Contract close", dueDate: "2027-03-28", status: "pending", progress: 0 },
    ],
  },
  {
    id: "prj-1043",
    code: "FKL-1043",
    name: "Claims Processing — Wave 2",
    client: "Meridian Insurance",
    businessUnit: "Insurance Operations",
    workType: "Non-voice",
    priority: "high",
    managerId: "FKL-002",
    assistantManagerId: "FKL-005",
    operationsManagerId: "FKL-006",
    seniorManagerId: "FKL-008",
    startDate: "2026-09-01",
    endDate: "2027-02-28",
    eta: "2027-03-18",
    projectAHT: 540,
    actualAHT: 611,
    plannedProduction: 96_000,
    actualProduction: 45_600,
    lastUpdated: "2026-12-01T19:40:00+05:30",
    staffing: { fte: 8, contract: 4 },
    milestones: [
      { name: "Process mapping", dueDate: "2026-09-30", status: "complete", progress: 1 },
      { name: "Pilot batch", dueDate: "2026-11-15", status: "missed", progress: 0.82 },
      { name: "Scale-up", dueDate: "2027-01-15", status: "pending", progress: 0 },
      { name: "Final reconciliation", dueDate: "2027-03-10", status: "pending", progress: 0 },
    ],
  },
  {
    id: "prj-1044",
    code: "FKL-1044",
    name: "KYC Backlog Clearance",
    client: "Aster Bank",
    businessUnit: "Financial Services",
    workType: "Back office",
    priority: "high",
    managerId: "FKL-003",
    assistantManagerId: "FKL-005",
    operationsManagerId: "FKL-006",
    seniorManagerId: "FKL-008",
    startDate: "2026-07-15",
    endDate: "2026-12-31",
    eta: "2027-01-22",
    projectAHT: 360,
    actualAHT: 418,
    plannedProduction: 72_000,
    actualProduction: 49_680,
    lastUpdated: "2026-11-19T11:05:00+05:30",
    staffing: { fte: 5, contract: 3 },
    milestones: [
      { name: "Backlog triage", dueDate: "2026-08-15", status: "complete", progress: 1 },
      { name: "50% clearance", dueDate: "2026-10-31", status: "complete", progress: 1 },
      { name: "100% clearance", dueDate: "2026-12-20", status: "in_progress", progress: 0.69 },
      { name: "QA sign-off", dueDate: "2027-01-20", status: "pending", progress: 0 },
    ],
  },
  {
    id: "prj-1045",
    code: "FKL-1045",
    name: "Order Management Support",
    client: "Northwind Retail",
    businessUnit: "Customer Experience",
    workType: "Blended",
    priority: "medium",
    managerId: "FKL-001",
    assistantManagerId: "FKL-004",
    operationsManagerId: "FKL-007",
    seniorManagerId: "FKL-008",
    startDate: "2026-05-15",
    endDate: "2027-05-14",
    eta: "2027-05-12",
    projectAHT: 300,
    actualAHT: 294,
    plannedProduction: 150_000,
    actualProduction: 84_000,
    lastUpdated: "2026-12-02T07:50:00+05:30",
    staffing: { fte: 7, contract: 2 },
    milestones: [
      { name: "Peak readiness", dueDate: "2026-08-30", status: "complete", progress: 1 },
      { name: "Festive surge cover", dueDate: "2026-11-10", status: "complete", progress: 1 },
      { name: "Post-peak stabilisation", dueDate: "2027-01-31", status: "in_progress", progress: 0.4 },
      { name: "Renewal review", dueDate: "2027-04-15", status: "pending", progress: 0 },
    ],
  },
  {
    id: "prj-1046",
    code: "FKL-1046",
    name: "Policy Renewals 2027",
    client: "Meridian Insurance",
    businessUnit: "Insurance Operations",
    workType: "Voice",
    priority: "medium",
    managerId: "FKL-002",
    assistantManagerId: "FKL-005",
    operationsManagerId: "FKL-007",
    seniorManagerId: "FKL-008",
    startDate: "2026-10-01",
    endDate: "2027-05-31",
    eta: "2027-05-28",
    projectAHT: 480,
    actualAHT: 523,
    plannedProduction: 84_000,
    actualProduction: 21_840,
    lastUpdated: "2026-12-01T16:20:00+05:30",
    staffing: { fte: 6, contract: 3 },
    milestones: [
      { name: "Campaign design", dueDate: "2026-10-20", status: "complete", progress: 1 },
      { name: "First renewal wave", dueDate: "2026-11-30", status: "in_progress", progress: 0.72 },
      { name: "Second wave", dueDate: "2027-02-15", status: "pending", progress: 0 },
      { name: "Campaign close", dueDate: "2027-05-05", status: "pending", progress: 0 },
    ],
  },
  {
    id: "prj-1047",
    code: "FKL-1047",
    name: "Voice Support — Bilingual",
    client: "Aster Bank",
    businessUnit: "Financial Services",
    workType: "Voice",
    priority: "high",
    managerId: "FKL-003",
    assistantManagerId: "FKL-005",
    operationsManagerId: "FKL-006",
    seniorManagerId: "FKL-008",
    startDate: "2026-04-01",
    endDate: "2026-12-20",
    eta: "2027-02-05",
    projectAHT: 450,
    actualAHT: 531,
    plannedProduction: 120_000,
    actualProduction: 92_400,
    lastUpdated: "2026-11-28T10:10:00+05:30",
    staffing: { fte: 5, contract: 3 },
    milestones: [
      { name: "Bilingual certification", dueDate: "2026-05-15", status: "complete", progress: 1 },
      { name: "Ramp to 120 seats", dueDate: "2026-09-01", status: "complete", progress: 1 },
      { name: "Peak season cover", dueDate: "2026-12-15", status: "missed", progress: 0.78 },
      { name: "Wind-down", dueDate: "2027-01-31", status: "pending", progress: 0 },
    ],
  },
  {
    id: "prj-1048",
    code: "FKL-1048",
    name: "Data Annotation Pilot",
    client: "Lumen AI Labs",
    businessUnit: "Data Services",
    workType: "Data",
    priority: "medium",
    managerId: "FKL-001",
    assistantManagerId: "FKL-004",
    operationsManagerId: "FKL-007",
    seniorManagerId: "FKL-008",
    startDate: "2026-10-15",
    endDate: "2027-02-15",
    eta: "2027-02-08",
    projectAHT: 240,
    actualAHT: 232,
    plannedProduction: 60_000,
    actualProduction: 24_600,
    lastUpdated: "2026-12-02T06:45:00+05:30",
    staffing: { fte: 5, contract: 2 },
    milestones: [
      { name: "Annotation guidelines", dueDate: "2026-10-30", status: "complete", progress: 1 },
      { name: "Pilot batch 1", dueDate: "2026-11-25", status: "complete", progress: 1 },
      { name: "Quality calibration", dueDate: "2027-01-10", status: "in_progress", progress: 0.35 },
      { name: "Final handover", dueDate: "2027-02-08", status: "pending", progress: 0 },
    ],
  },
  {
    id: "prj-1049",
    code: "FKL-1049",
    name: "Invoice Reconciliation",
    client: "LedgerWorks",
    businessUnit: "Finance Operations",
    workType: "Back office",
    priority: "low",
    managerId: "FKL-002",
    assistantManagerId: "FKL-005",
    operationsManagerId: "FKL-007",
    seniorManagerId: "FKL-008",
    startDate: "2026-08-01",
    endDate: "2027-01-31",
    eta: "2027-02-02",
    projectAHT: 330,
    actualAHT: 341,
    plannedProduction: 66_000,
    actualProduction: 44_880,
    lastUpdated: "2026-12-01T21:30:00+05:30",
    staffing: { fte: 5, contract: 2 },
    milestones: [
      { name: "Ledger mapping", dueDate: "2026-08-25", status: "complete", progress: 1 },
      { name: "Exception backlog", dueDate: "2026-10-30", status: "complete", progress: 1 },
      { name: "Month-end close", dueDate: "2026-12-31", status: "in_progress", progress: 0.72 },
      { name: "Final reconciliation", dueDate: "2027-01-24", status: "pending", progress: 0 },
    ],
  },
  {
    id: "prj-1050",
    code: "FKL-1050",
    name: "Returns & Refunds Desk",
    client: "Northwind Retail",
    businessUnit: "Customer Experience",
    workType: "Non-voice",
    priority: "medium",
    managerId: "FKL-003",
    assistantManagerId: "FKL-004",
    operationsManagerId: "FKL-007",
    seniorManagerId: "FKL-008",
    startDate: "2026-06-15",
    endDate: "2027-02-28",
    eta: "2027-03-15",
    projectAHT: 390,
    actualAHT: 429,
    plannedProduction: 90_000,
    actualProduction: 54_900,
    lastUpdated: "2026-11-30T15:00:00+05:30",
    staffing: { fte: 6, contract: 2 },
    milestones: [
      { name: "Returns workflow live", dueDate: "2026-07-20", status: "complete", progress: 1 },
      { name: "Refund automation", dueDate: "2026-10-10", status: "complete", progress: 1 },
      { name: "Peak returns cover", dueDate: "2026-12-20", status: "in_progress", progress: 0.61 },
      { name: "Season close", dueDate: "2027-03-10", status: "pending", progress: 0 },
    ],
  },
  {
    id: "prj-1051",
    code: "FKL-1051",
    name: "Chatbot QA & Tagging",
    client: "Lumen AI Labs",
    businessUnit: "Data Services",
    workType: "Quality",
    priority: "low",
    managerId: "FKL-003",
    assistantManagerId: "FKL-005",
    operationsManagerId: "FKL-007",
    seniorManagerId: "FKL-008",
    startDate: "2026-09-15",
    endDate: "2027-03-31",
    eta: "2027-03-15",
    projectAHT: 210,
    actualAHT: 205,
    plannedProduction: 48_000,
    actualProduction: 21_120,
    lastUpdated: "2026-12-02T09:05:00+05:30",
    staffing: { fte: 3, contract: 2 },
    milestones: [
      { name: "Taxonomy v1", dueDate: "2026-10-05", status: "complete", progress: 1 },
      { name: "Tagging pilot", dueDate: "2026-11-20", status: "complete", progress: 1 },
      { name: "QA calibration", dueDate: "2027-01-20", status: "in_progress", progress: 0.45 },
      { name: "Model handover", dueDate: "2027-03-06", status: "pending", progress: 0 },
    ],
  },
];

const PHASE_WINDOWS: { name: ProjectPhaseName; to: number }[] = [
  { name: "feasibility", to: 0.12 },
  { name: "pilot", to: 0.32 },
  { name: "production", to: 0.9 },
  { name: "rework", to: 1 },
];

function buildPhases(seed: ProjectSeed): ProjectPhase[] {
  const totalDays = Math.max(1, diffDays(seed.startDate, seed.endDate));
  let cursor = seed.startDate;

  return PHASE_WINDOWS.map((window) => {
    const startDate = cursor;
    const endDate =
      window.to === 1
        ? seed.endDate
        : addDays(seed.startDate, Math.max(1, Math.round(totalDays * window.to)));
    cursor = addDays(endDate, 1);

    return {
      id: `${seed.id}-phase-${window.name}`,
      name: window.name,
      startDate,
      endDate,
      status:
        endDate < DATA_AS_OF_ISO
          ? "complete"
          : startDate <= DATA_AS_OF_ISO
            ? "in_progress"
            : "pending",
    };
  });
}

function buildProjects(): Project[] {
  return PROJECT_SEEDS.map((seed, index) => ({
    id: seed.id,
    code: seed.code,
    name: seed.name,
    client: seed.client,
    businessUnit: seed.businessUnit,
    workType: seed.workType,
    priority: seed.priority,
    managerId: seed.managerId,
    assistantManagerId: seed.assistantManagerId,
    operationsManagerId: seed.operationsManagerId,
    seniorManagerId: seed.seniorManagerId,
    startDate: seed.startDate,
    endDate: seed.endDate,
    eta: seed.eta,
    phases: buildPhases(seed),
    projectAHT: seed.projectAHT,
    actualAHT: seed.actualAHT,
    plannedProduction: seed.plannedProduction,
    actualProduction: seed.actualProduction,
    lastUpdated: seed.lastUpdated,
    milestones: seed.milestones.map((milestone, milestoneIndex) => ({
      id: `${seed.id}-ms-${milestoneIndex + 1}`,
      name: milestone.name,
      dueDate: milestone.dueDate,
      status: milestone.status,
      progress: milestone.progress,
    })),
    tint: PROJECT_TINTS[index % PROJECT_TINTS.length],
  })) as Project[];
}

/* -------------------------------------------------------------- employees */

function designationFor(index: number, teamSize: number): Designation {
  if (index === 0) return "Team Lead";
  if (index === 1) return "QA Specialist";
  if (index === 2 && teamSize >= 7) return "Trainer";
  if (index % 4 === 0) return "Senior Analyst";
  return "Analyst";
}

function allocationFor(index: number): number {
  if (index === 0) return 100;
  if (index % 11 === 9) return 60;
  if (index % 7 === 5) return 80;
  return 100;
}

function buildEmployees(projects: Project[]): Employee[] {
  const employees: Employee[] = [];

  /* Leadership is counted in the workforce but not in production headcount. */
  LEADERSHIP.forEach((leader, index) => {
    employees.push({
      id: leader.id,
      name: leader.name,
      email: emailFor(leader.name),
      designation: leader.designation,
      employmentType: "FTE",
      currentProjectId: null,
      previousProjectId: null,
      managerId: "FKL-008",
      allocationPercent: 100,
      weeklyCapacityHours: 40,
      availableCapacityHours: 0,
      actualAHT: 0,
      expectedAHT: 0,
      productionProgress: 0,
      status: "Allocated",
      joinedOn: `20${18 + (index % 5)}-0${(index % 8) + 1}-${String((index % 24) + 4).padStart(2, "0")}`,
      lastMovementOn: null,
      location: LOCATIONS[index % LOCATIONS.length],
      skills: SKILLS[leader.designation] ?? [],
      managerRole: leader.role,
    });
  });

  let employeeIndex = 0;

  projects.forEach((project, projectIndex) => {
    const seed = PROJECT_SEEDS[projectIndex];
    const teamSize = seed.staffing.fte + seed.staffing.contract;
    const totalProduction = project.plannedProduction;

    for (let member = 0; member < teamSize; member += 1) {
      const employmentType: EmploymentType =
        member < seed.staffing.fte ? "FTE" : "Contract";
      const designation = designationFor(member, teamSize);
      const allocation = allocationFor(member + projectIndex);
      const employeeNumber = 9 + employeeIndex;
      const id = `FKL-${String(employeeNumber).padStart(3, "0")}`;
      const name = makeName(employeeIndex);
      const ahtWave = 0.94 + ((member * 3 + projectIndex * 2) % 9) * 0.015;
      const progressWave = 0.94 + ((member + projectIndex) % 5) * 0.022;

      employees.push({
        id,
        name,
        email: emailFor(name),
        designation,
        employmentType,
        currentProjectId: project.id,
        previousProjectId: null,
        managerId: project.managerId,
        allocationPercent: allocation,
        weeklyCapacityHours: 40,
        availableCapacityHours: ((100 - allocation) / 100) * 40,
        actualAHT: Math.round(project.actualAHT * ahtWave),
        expectedAHT: project.projectAHT,
        productionProgress: Math.min(
          0.99,
          (project.actualProduction / totalProduction) * progressWave,
        ),
        status: allocation === 100 ? "Allocated" : "Partially Allocated",
        joinedOn: `20${24 + (member % 2)}-0${(member % 9) + 1}-${String(((member * 3) % 24) + 4).padStart(2, "0")}`,
        lastMovementOn: null,
        location: LOCATIONS[(member + projectIndex) % LOCATIONS.length],
        skills: SKILLS[designation] ?? [],
      });
      employeeIndex += 1;
    }
  });

  /* Bench capacity: available for redeployment. */
  const benchPlan: { fte: number; contract: number } = { fte: 5, contract: 3 };
  const benchTypes: EmploymentType[] = [
    ...Array<EmploymentType>(benchPlan.fte).fill("FTE"),
    ...Array<EmploymentType>(benchPlan.contract).fill("Contract"),
  ];

  benchTypes.forEach((employmentType, benchIndex) => {
    const employeeNumber = 9 + employeeIndex;
    const id = `FKL-${String(employeeNumber).padStart(3, "0")}`;
    const name = makeName(employeeIndex);
    const designation: Designation =
      benchIndex === 0 ? "Senior Analyst" : benchIndex === 1 ? "Team Lead" : "Analyst";
    employees.push({
      id,
      name,
      email: emailFor(name),
      designation,
      employmentType,
      currentProjectId: null,
      previousProjectId: benchIndex === 0 ? "prj-1047" : benchIndex === 1 ? "prj-1044" : null,
      managerId: "FKL-008",
      allocationPercent: 0,
      weeklyCapacityHours: 40,
      availableCapacityHours: 40,
      actualAHT: benchIndex === 0 ? 508 : benchIndex === 1 ? 401 : 442,
      expectedAHT: benchIndex === 0 ? 450 : benchIndex === 1 ? 360 : 420,
      productionProgress: 0,
      status: "Available",
      joinedOn: `2025-0${(benchIndex % 8) + 1}-1${benchIndex % 9}`,
      lastMovementOn: benchIndex < 2 ? (benchIndex === 0 ? "2026-11-26" : "2026-11-15") : null,
      location: LOCATIONS[benchIndex % LOCATIONS.length],
      skills: SKILLS[designation] ?? [],
    });
    employeeIndex += 1;
  });

  return employees;
}

function buildAssignments(employees: Employee[], projects: Project[]): ProjectAssignment[] {
  const projectMap = new Map(projects.map((project) => [project.id, project]));
  return employees
    .filter((employee) => employee.currentProjectId && !employee.managerRole)
    .map((employee) => {
      const project = projectMap.get(employee.currentProjectId ?? "");
      return {
        id: `asg-${employee.id}`,
        projectId: employee.currentProjectId ?? "",
        employeeId: employee.id,
        role: employee.designation as Designation,
        allocationPercent: employee.allocationPercent,
        startDate: project?.startDate ?? DATA_AS_OF_ISO,
        endDate: project?.endDate ?? null,
        employmentType: employee.employmentType,
      };
    });
}

/* -------------------------------------------------------------- movements */

interface MovementSeed {
  newProjectId: string | null;
  previousProjectId: string | null;
  effectiveDate: string;
  reason: string;
  approvedBy: string;
  type: EmployeeMovement["type"];
  allocationBefore: number;
  allocationAfter: number;
  previousDesignation?: Designation;
  newDesignation?: Designation;
  employeeId?: string;
}

const MOVEMENT_SEEDS: MovementSeed[] = [
  {
    newProjectId: "prj-1042",
    previousProjectId: "prj-1044",
    effectiveDate: "2026-08-13",
    reason: "Pod rebalanced after renewal start date moved; Tier-1 volume ahead of plan.",
    approvedBy: "Ananya Rao",
    type: "allocation_change",
    allocationBefore: 80,
    allocationAfter: 100,
  },
  {
    newProjectId: "prj-1042",
    previousProjectId: "prj-1050",
    effectiveDate: "2026-10-06",
    reason: "Peak-season coverage for the retail account; six-week deployment.",
    approvedBy: "Ananya Rao",
    type: "transfer",
    allocationBefore: 100,
    allocationAfter: 100,
  },
  {
    newProjectId: "prj-1043",
    previousProjectId: "prj-1047",
    effectiveDate: "2026-11-24",
    reason: "Claims surge support; bilingual queue volumes stabilised.",
    approvedBy: "Kabir Menon",
    type: "transfer",
    allocationBefore: 80,
    allocationAfter: 100,
  },
  {
    newProjectId: "prj-1043",
    previousProjectId: "prj-1049",
    effectiveDate: "2026-11-10",
    reason: "Skill match: prior insurance claims processing experience.",
    approvedBy: "Kabir Menon",
    type: "transfer",
    allocationBefore: 100,
    allocationAfter: 100,
  },
  {
    newProjectId: "prj-1044",
    previousProjectId: "prj-1047",
    effectiveDate: "2026-09-15",
    reason: "Backlog clearance pod formed to recover the KYC schedule.",
    approvedBy: "Nisha Verma",
    type: "transfer",
    allocationBefore: 100,
    allocationAfter: 100,
  },
  {
    newProjectId: "prj-1045",
    previousProjectId: "prj-1049",
    effectiveDate: "2026-10-01",
    reason: "Order desk expansion for the festive trading period.",
    approvedBy: "Ananya Rao",
    type: "transfer",
    allocationBefore: 100,
    allocationAfter: 100,
  },
  {
    newProjectId: "prj-1046",
    previousProjectId: "prj-1051",
    effectiveDate: "2026-11-02",
    reason: "Promoted to Team Lead and moved to the renewals pod.",
    approvedBy: "Kabir Menon",
    type: "promotion",
    allocationBefore: 100,
    allocationAfter: 100,
    previousDesignation: "Senior Analyst",
    newDesignation: "Team Lead",
  },
  {
    newProjectId: "prj-1047",
    previousProjectId: "prj-1050",
    effectiveDate: "2026-10-20",
    reason: "Bilingual coverage gap on the Spanish queue.",
    approvedBy: "Nisha Verma",
    type: "transfer",
    allocationBefore: 80,
    allocationAfter: 100,
  },
  {
    newProjectId: "prj-1048",
    previousProjectId: "prj-1051",
    effectiveDate: "2026-11-28",
    reason: "Annotation pilot scale-up; QA calibration ownership.",
    approvedBy: "Ananya Rao",
    type: "allocation_change",
    allocationBefore: 60,
    allocationAfter: 100,
  },
  {
    newProjectId: "prj-1049",
    previousProjectId: "prj-1046",
    effectiveDate: "2026-10-12",
    reason: "Renewals wave deferred; redeployed to invoice reconciliation.",
    approvedBy: "Kabir Menon",
    type: "transfer",
    allocationBefore: 100,
    allocationAfter: 80,
  },
  {
    newProjectId: "prj-1050",
    previousProjectId: "prj-1047",
    effectiveDate: "2026-09-28",
    reason: "Released from bilingual queue after automation of refund triage.",
    approvedBy: "Nisha Verma",
    type: "transfer",
    allocationBefore: 100,
    allocationAfter: 100,
  },
  {
    newProjectId: "prj-1051",
    previousProjectId: "prj-1048",
    effectiveDate: "2026-11-20",
    reason: "Internal move to QA tagging after taxonomy certification.",
    approvedBy: "Ananya Rao",
    type: "transfer",
    allocationBefore: 100,
    allocationAfter: 100,
  },
  {
    newProjectId: "prj-1045",
    previousProjectId: "prj-1044",
    effectiveDate: "2026-11-06",
    reason: "KYC backlog stabilised; redeployed to the order management desk.",
    approvedBy: "Ananya Rao",
    type: "transfer",
    allocationBefore: 100,
    allocationAfter: 100,
  },
  {
    newProjectId: "prj-1043",
    previousProjectId: "prj-1042",
    effectiveDate: "2026-12-01",
    reason: "Temporary claims escalation cover for the month-end peak.",
    approvedBy: "Kabir Menon",
    type: "transfer",
    allocationBefore: 100,
    allocationAfter: 100,
  },
];

function buildMovements(employees: Employee[]): {
  movements: EmployeeMovement[];
  employees: Employee[];
} {
  const nextEmployees = employees.map((employee) => ({ ...employee }));
  const used = new Set<string>();
  const movements: EmployeeMovement[] = [];
  const byProject = new Map<string, Employee[]>();

  nextEmployees.forEach((employee) => {
    if (!employee.currentProjectId || employee.managerRole) return;
    const list = byProject.get(employee.currentProjectId) ?? [];
    list.push(employee);
    byProject.set(employee.currentProjectId, list);
  });

  MOVEMENT_SEEDS.forEach((seed, index) => {
    const pool = seed.newProjectId ? byProject.get(seed.newProjectId) ?? [] : [];
    const employee = [...pool]
      .reverse()
      .find((candidate) => !used.has(candidate.id));

    if (!employee) return;
    used.add(employee.id);
    const target = nextEmployees.find((candidate) => candidate.id === employee.id);
    if (!target) return;

    const previousDesignation =
      seed.previousDesignation ?? target.designation;
    if (seed.newDesignation) target.designation = seed.newDesignation;
    target.previousProjectId = seed.previousProjectId;
    target.allocationPercent = seed.allocationAfter;
    target.status = seed.allocationAfter === 100 ? "Allocated" : "Partially Allocated";
    target.availableCapacityHours = ((100 - seed.allocationAfter) / 100) * 40;
    target.lastMovementOn = seed.effectiveDate;

    movements.push({
      id: `mov-${String(index + 1).padStart(3, "0")}`,
      employeeId: employee.id,
      previousProjectId: seed.previousProjectId,
      newProjectId: seed.newProjectId,
      previousDesignation: previousDesignation as Designation,
      newDesignation: (seed.newDesignation ?? target.designation) as Designation,
      effectiveDate: seed.effectiveDate,
      allocationBefore: seed.allocationBefore,
      allocationAfter: seed.allocationAfter,
      reason: seed.reason,
      approvedBy: seed.approvedBy,
      type: seed.type,
    });
  });

  /* Bench releases are part of the movement ledger too. */
  const bench = nextEmployees.filter((employee) => employee.status === "Available");
  bench.slice(0, 2).forEach((employee, index) => {
    const previousProjectId = employee.previousProjectId;
    if (!previousProjectId) return;
    employee.lastMovementOn = index === 0 ? "2026-11-26" : "2026-11-15";
    employee.availableCapacityHours = 40;
    employee.allocationPercent = 0;
    movements.push({
      id: `mov-bench-${index + 1}`,
      employeeId: employee.id,
      previousProjectId,
      newProjectId: null,
      previousDesignation: employee.designation as Designation,
      newDesignation: employee.designation as Designation,
      effectiveDate: employee.lastMovementOn,
      allocationBefore: 100,
      allocationAfter: 0,
      reason:
        index === 0
          ? "Project wind-down; released to bench for redeployment."
          : "Backlog pod right-sized; released to bench for redeployment.",
      approvedBy: "Nisha Verma",
      type: "release",
    });
  });

  return {
    movements: movements.sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate)),
    employees: nextEmployees,
  };
}

/* ---------------------------------------------------------------- managers */

function buildManagers(projects: Project[]): ProjectManager[] {
  return LEADERSHIP.map((leader, index) => ({
    id: `mgr-${String(index + 1).padStart(2, "0")}`,
    employeeId: leader.id,
    name: leader.name,
    role: leader.role,
    designation: leader.designation,
    email: emailFor(leader.name),
    projectIds: projects
      .filter((project) => {
        if (leader.role === "SM") return true;
        if (leader.role === "PM") return project.managerId === leader.id;
        if (leader.role === "AM") return project.assistantManagerId === leader.id;
        return project.operationsManagerId === leader.id;
      })
      .map((project) => project.id),
    avatarTint: leader.tint,
  }));
}

/* ------------------------------------------------------------------ export */

export interface BaseSnapshot extends Omit<DemoSnapshot, "alerts"> {
  alerts: DemoSnapshot["alerts"];
}

export function createBaseSnapshot(): BaseSnapshot {
  const projects = buildProjects();
  const employees = buildEmployees(projects);
  const managers = buildManagers(projects);
  const movementResult = buildMovements(employees);

  /* Assignments refer to the employees after movement updates. */
  const finalAssignments = buildAssignments(movementResult.employees, projects).map(
    (assignment) => {
      const moved = movementResult.movements.find(
        (movement) => movement.employeeId === assignment.employeeId,
      );
      return moved
        ? { ...assignment, allocationPercent: moved.allocationAfter }
        : assignment;
    },
  );

  return {
    asOf: DATA_AS_OF_TIME,
    projects,
    employees: movementResult.employees,
    assignments: finalAssignments,
    managers,
    movements: movementResult.movements,
    alerts: [],
    notificationSettings: DEFAULT_NOTIFICATION_SETTINGS,
  };
}

export function nextBusinessDay(iso: string): string {
  let next = addDays(iso, 1);
  while ([0, 6].includes(new Date(`${next}T00:00:00Z`).getUTCDay())) {
    next = addDays(next, 1);
  }
  return next;
}

export function daysSince(iso: string, asOf: string = DATA_AS_OF_ISO): number {
  return Math.max(0, diffDays(iso.slice(0, 10), asOf));
}
