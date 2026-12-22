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
  superuserOnly?: boolean;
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
// Navigation order here is the source of truth for sidebar and Users & Roles module ordering.
export const RBAC_MODULES: ModuleDef[] = [
  {
    id: "workforce",
    label: "Workforce",
    route: "/workforce",
    description: "FTE, contract and designation mix",
    section: "Navigation",
    viewKey: "employees.read",
    permissions: [
      { action: "view", label: "View", key: "employees.read" },
      { action: "create", label: "Create", key: "assignments.write" },
      { action: "edit", label: "Edit", key: "movements.write" },
      { action: "export", label: "Export", key: "employees.export" },
    ],
  },
  {
    id: "alerts",
    label: "Contract Alerts",
    route: "/alerts",
    description: "Signals, ownership and resolution",
    section: "Navigation",
    viewKey: "alerts.read",
    permissions: [
      { action: "view", label: "View", key: "alerts.read" },
      { action: "edit", label: "Edit", key: "alerts.write" },
      { action: "approve", label: "Approve", key: "alerts.write" },
    ],
  },
  {
    id: "employees",
    label: "Workforce Dump",
    route: "/employees",
    description: "People profiles and movements",
    section: "Navigation",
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
    id: "employment-movement",
    label: "Employment Movement",
    route: "/employment-movement",
    description: "Manager and project movement history",
    section: "Navigation",
    viewKey: "movements.read",
    permissions: [
      { action: "view", label: "View", key: "movements.read" },
      { action: "create", label: "Create", key: "movements.write" },
      { action: "edit", label: "Edit", key: "movements.write" },
      { action: "export", label: "Export", key: "exports.run" },
    ],
  },
  {
    id: "grading",
    label: "Grading Scale",
    route: "/grading",
    description: "Manager project-wise employee grading",
    section: "Navigation",
    viewKey: "evaluations.read",
    permissions: [
      { action: "view", label: "View", key: "evaluations.read" },
      { action: "create", label: "Create", key: "evaluations.write" },
      { action: "edit", label: "Edit", key: "evaluations.admin" },
      { action: "approve", label: "Approve", key: "evaluations.admin" },
    ],
  },
  {
    id: "grade-history",
    label: "Employee Grade History",
    route: "/grade-history",
    description: "Centralized audit record of all manager grading submissions",
    section: "Navigation",
    viewKey: "evaluations.admin",
    superuserOnly: true,
    permissions: [
      { action: "view", label: "View", key: "evaluations.admin" },
      { action: "export", label: "Export", key: "evaluations.admin" },
    ],
  },
  {
    id: "employment-lifecycle",
    label: "Employment Lifecycle",
    route: "/employment-lifecycle",
    description: "Manager project grading and performance reviews",
    section: "Navigation",
    viewKey: "evaluations.read",
    permissions: [
      { action: "view", label: "View", key: "evaluations.read" },
      { action: "create", label: "Create", key: "evaluations.write" },
      { action: "edit", label: "Edit", key: "evaluations.write" },
      { action: "approve", label: "Approve", key: "evaluations.admin" },
    ],
  },
  {
    id: "exited-employees",
    label: "Exited Employees",
    route: "/exited-employees",
    description: "Exited employee records and import history",
    section: "Navigation",
    viewKey: "exited_employees.read",
    permissions: [
      { action: "view", label: "View", key: "exited_employees.read" },
      { action: "create", label: "Create", key: "exited_employees.write" },
      { action: "edit", label: "Edit", key: "exited_employees.write" },
      { action: "delete", label: "Delete", key: "exited_employees.delete" },
      { action: "export", label: "Export", key: "exited_employees.export" },
    ],
  },
  {
    id: "users",
    label: "Users & Roles",
    route: "/users",
    description: "User management and permissions",
    section: "Navigation",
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
    section: "Navigation",
    viewKey: "audit.read",
    permissions: [
      { action: "view", label: "View", key: "audit.read" },
      { action: "export", label: "Export", key: "audit.export" },
    ],
  },
  {
    id: "settings",
    label: "Settings",
    route: "/settings",
    description: "Notifications and data controls",
    section: "Navigation",
    viewKey: "settings.read",
    permissions: [
      { action: "view", label: "View", key: "settings.read" },
      { action: "edit", label: "Edit", key: "settings.write" },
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
