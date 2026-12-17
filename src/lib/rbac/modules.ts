export type PermissionAction = "view" | "create" | "edit" | "delete" | "export" | "approve";

export type ModulePermissionDef = {
  action: PermissionAction;
  label: string;
  key: string; // backend permission key
};

export type ModuleDef = {
  id: string;
  label: string;
  route: string;
  description: string;
  section: string;
  permissions: ModulePermissionDef[];
  // which permission gates visibility in sidebar/route access
  viewKey?: string;
};

export const PERMISSION_ACTIONS: { action: PermissionAction; label: string }[] = [
  { action: "view", label: "View" },
  { action: "create", label: "Create" },
  { action: "edit", label: "Edit" },
  { action: "delete", label: "Delete" },
  { action: "export", label: "Export" },
  { action: "approve", label: "Approve" },
];

// Canonical module catalog. Keep in sync with actual sidebar routes and backend permission keys.
// "key" values must match rows in the permissions table.
export const RBAC_MODULES: ModuleDef[] = [
  {
    id: "overview",
    label: "Overview",
    route: "/",
    description: "Portfolio health and KPI cockpit",
    section: "Command",
    viewKey: "projects.read",
    permissions: [
      { action: "view", label: "View", key: "projects.read" },
      { action: "export", label: "Export", key: "reports.export" },
    ],
  },
  {
    id: "projects",
    label: "Projects",
    route: "/projects",
    description: "Delivery detail and ETA tracking",
    section: "Command",
    viewKey: "projects.read",
    permissions: [
      { action: "view", label: "View", key: "projects.read" },
      { action: "create", label: "Create", key: "projects.write" },
      { action: "edit", label: "Edit", key: "projects.write" },
      { action: "delete", label: "Delete", key: "projects.delete" },
      { action: "export", label: "Export", key: "projects.export" },
    ],
  },
  {
    id: "alerts",
    label: "Alerts & Issues",
    route: "/alerts",
    description: "Signals, ownership and resolution",
    section: "Command",
    viewKey: "alerts.read",
    permissions: [
      { action: "view", label: "View", key: "alerts.read" },
      { action: "edit", label: "Edit", key: "alerts.write" },
      { action: "approve", label: "Approve", key: "alerts.write" },
    ],
  },
  {
    id: "workforce",
    label: "Workforce",
    route: "/workforce",
    description: "FTE, contract and designation mix",
    section: "People & capacity",
    viewKey: "employees.read",
    permissions: [
      { action: "view", label: "View", key: "employees.read" },
      { action: "create", label: "Create", key: "assignments.write" },
      { action: "edit", label: "Edit", key: "movements.write" },
      { action: "export", label: "Export", key: "employees.export" },
    ],
  },
  {
    id: "employees",
    label: "Employee Directory",
    route: "/employees",
    description: "People profiles and movements",
    section: "People & capacity",
    viewKey: "employees.read",
    permissions: [
      { action: "view", label: "View", key: "employees.read" },
      { action: "create", label: "Create", key: "employees.write" },
      { action: "edit", label: "Edit", key: "employees.write" },
      { action: "delete", label: "Delete", key: "employees.delete" },
      { action: "export", label: "Export", key: "employees.export" },
    ],
  },
  {
    id: "exited-employees",
    label: "Exited Employees",
    route: "/exited-employees",
    description: "Exited employee records and import history",
    section: "People & capacity",
    viewKey: "exited_employees.read",
    permissions: [
      { action: "view", label: "View", key: "exited_employees.read" },
      { action: "create", label: "Create", key: "exited_employees.write" },
      { action: "edit", label: "Edit", key: "exited_employees.write" },
      { action: "export", label: "Export", key: "exited_employees.export" },
    ],
  },
  {
    id: "employment-lifecycle",
    label: "Employment Lifecycle",
    route: "/employment-lifecycle",
    description: "Manager project grading and performance reviews",
    section: "People & capacity",
    viewKey: "evaluations.read",
    permissions: [
      { action: "view", label: "View", key: "evaluations.read" },
      { action: "create", label: "Create", key: "evaluations.write" },
      { action: "edit", label: "Edit", key: "evaluations.write" },
      { action: "approve", label: "Approve", key: "evaluations.admin" },
    ],
  },
  {
    id: "grading",
    label: "Grading",
    route: "/grading",
    description: "Manager project-wise employee grading",
    section: "People & capacity",
    viewKey: "evaluations.read",
    permissions: [
      { action: "view", label: "View", key: "evaluations.read" },
      { action: "create", label: "Create", key: "evaluations.write" },
      { action: "edit", label: "Edit", key: "evaluations.admin" },
      { action: "approve", label: "Approve", key: "evaluations.admin" },
    ],
  },
  {
    id: "settings",
    label: "Settings",
    route: "/settings",
    description: "Notifications and data controls",
    section: "Workspace",
    viewKey: "settings.read",
    permissions: [
      { action: "view", label: "View", key: "settings.read" },
      { action: "edit", label: "Edit", key: "settings.write" },
    ],
  },
  {
    id: "users",
    label: "Users & Roles",
    route: "/users",
    description: "User management and permissions",
    section: "Admin",
    viewKey: "users.read",
    permissions: [
      { action: "view", label: "View", key: "users.read" },
      { action: "create", label: "Create", key: "users.write" },
      { action: "edit", label: "Edit", key: "users.write" },
      { action: "delete", label: "Delete", key: "users.delete" },
    ],
  },
  {
    id: "audit",
    label: "Audit Log",
    route: "/audit",
    description: "System activity and change history",
    section: "Admin",
    viewKey: "audit.read",
    permissions: [
      { action: "view", label: "View", key: "audit.read" },
      { action: "export", label: "Export", key: "audit.export" },
    ],
  },
];

export const ALL_PERMISSION_KEYS = Array.from(
  new Set(RBAC_MODULES.flatMap((m) => m.permissions.map((p) => p.key))),
);

export function moduleViewKey(route: string): string | undefined {
  const clean = route.split("?")[0];
  const found = RBAC_MODULES.find((m) => m.route === clean || (m.route !== "/" && clean.startsWith(m.route + "/")));
  return found?.viewKey;
}
