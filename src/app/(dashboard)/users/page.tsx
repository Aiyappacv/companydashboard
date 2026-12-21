"use client";

import * as React from "react";
import { toast } from "sonner";
import { Eye, EyeOff, Plus, RefreshCw, Save, Shield, ShieldAlert, Trash2 } from "lucide-react";
import { PageHeader, Panel, SectionHeading } from "@/components/dashboard/page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiFetch } from "@/lib/api/client";
import { useAuth } from "@/components/providers/auth-provider";
import { cn } from "@/lib/utils";
import { RBAC_MODULES, PERMISSION_ACTIONS, type PermissionAction } from "@/lib/rbac/modules";

type UserRow = { id: string; email: string; fullName: string; role: string; isActive: boolean; employeeId: string | null; lastLoginAt: string | null; createdAt?: string | null };
type PermissionRow = { key: string; description: string; category: string; isSensitive: boolean };
type RoleRow = { key: string; name: string; description?: string | null; isSystem: boolean; isActive?: boolean; permissions: string[] };
type UserPerms = { role: string; defaults: string[]; overrides: { permissionKey: string; effect: "GRANT" | "DENY" }[]; effective: string[] };

type DraftMatrix = Record<string, Record<string, boolean>>; // roleKey -> permissionKey -> enabled

function emptyDraftFromRoles(roles: RoleRow[]): DraftMatrix {
  const out: DraftMatrix = {};
  for (const r of roles) out[r.key] = Object.fromEntries((r.permissions || []).map((k) => [k, true]));
  return out;
}

function cloneDraft(d: DraftMatrix): DraftMatrix {
  return Object.fromEntries(Object.entries(d).map(([rk, perms]) => [rk, { ...perms }]));
}

function hasPerm(draft: DraftMatrix, roleKey: string, key: string): boolean {
  if (roleKey === "SUPERUSER") return true;
  return !!draft[roleKey]?.[key];
}

function setPerm(draft: DraftMatrix, roleKey: string, key: string, value: boolean): DraftMatrix {
  if (roleKey === "SUPERUSER") return draft;
  const next = cloneDraft(draft);
  next[roleKey] = { ...(next[roleKey] || {}) };
  if (value) next[roleKey][key] = true;
  else delete next[roleKey][key];
  return next;
}

function setMany(draft: DraftMatrix, roleKey: string, keys: string[], value: boolean): DraftMatrix {
  if (roleKey === "SUPERUSER") return draft;
  const next = cloneDraft(draft);
  next[roleKey] = { ...(next[roleKey] || {}) };
  for (const k of keys) {
    if (value) next[roleKey][k] = true;
    else delete next[roleKey][k];
  }
  return next;
}

function moduleActionKey(action: PermissionAction, modId: string): string | undefined {
  const mod = RBAC_MODULES.find((m) => m.id === modId);
  return mod?.permissions.find((p) => p.action === action)?.key;
}

function roleKeysFromDraft(draft: DraftMatrix, roleKey: string): string[] {
  return Object.keys(draft[roleKey] || {}).sort();
}

export default function UsersPage() {
  const { hasPermission, user: me, refreshMe } = useAuth();
  const [users, setUsers] = React.useState<UserRow[]>([]);
  const [roles, setRoles] = React.useState<RoleRow[]>([]);
  const [permissions, setPermissions] = React.useState<PermissionRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [savingRoleKey, setSavingRoleKey] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState<DraftMatrix>({});
  const [savedDraft, setSavedDraft] = React.useState<DraftMatrix>({});
  const [search, setSearch] = React.useState("");
  const [selectedRoleForMatrix, setSelectedRoleForMatrix] = React.useState<string>("ADMIN");
  // const [showOnlyDifferences, setShowOnlyDifferences] = React.useState(false);

  // user form
  const [form, setForm] = React.useState({ email: "", password: "", fullName: "", role: "VIEWER", employeeId: "" });
  const [showCreatePassword, setShowCreatePassword] = React.useState(false);
  const [showEditPassword, setShowEditPassword] = React.useState(false);
  const [creating, setCreating] = React.useState(false);

  // role create
  const [roleDialogOpen, setRoleDialogOpen] = React.useState(false);
  const [newRole, setNewRole] = React.useState({ name: "", description: "" });
  const [creatingRole, setCreatingRole] = React.useState(false);

  // edit user
  const [editUser, setEditUser] = React.useState<UserRow | null>(null);
  const [editForm, setEditForm] = React.useState({ fullName: "", role: "VIEWER", employeeId: "", isActive: true, password: "" });
  const [savingUser, setSavingUser] = React.useState(false);

  // delete user
  const [deleteUserRow, setDeleteUserRow] = React.useState<UserRow | null>(null);
  const [deletingUser, setDeletingUser] = React.useState(false);

  // per-user overrides dialog
  const [permUser, setPermUser] = React.useState<UserRow | null>(null);
  const [userPerms, setUserPerms] = React.useState<UserPerms | null>(null);
  const [overrideDraft, setOverrideDraft] = React.useState<Record<string, "inherit" | "grant" | "deny">>({});
  const [savingOverrides, setSavingOverrides] = React.useState(false);
  const [permSearch, setPermSearch] = React.useState("");

  // matrix: individual-user mode
  const [configMode, setConfigMode] = React.useState<"role" | "user">("role");
  const [selectedMatrixUserId, setSelectedMatrixUserId] = React.useState<string>("");
  const [matrixUserPerms, setMatrixUserPerms] = React.useState<UserPerms | null>(null);
  const [matrixOverrideDraft, setMatrixOverrideDraft] = React.useState<Record<string, "inherit" | "grant" | "deny">>({});
  const [matrixSavedOverrideDraft, setMatrixSavedOverrideDraft] = React.useState<Record<string, "inherit" | "grant" | "deny">>({});
  const [loadingMatrixUser, setLoadingMatrixUser] = React.useState(false);
  const [savingMatrixUser, setSavingMatrixUser] = React.useState(false);
  const [matrixUserSearch, setMatrixUserSearch] = React.useState("");

  // confirm
  const [confirmSaveRole, setConfirmSaveRole] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const [usersRes, rolesRes, permsRes] = await Promise.all([
        apiFetch<{ data: UserRow[] }>("/users"),
        apiFetch<{ data: RoleRow[] }>("/rbac/roles"),
        apiFetch<{ data: PermissionRow[] }>("/rbac/permissions"),
      ]);
      setUsers(usersRes.data);
      setRoles(rolesRes.data);
      setPermissions(permsRes.data);
      const d = emptyDraftFromRoles(rolesRes.data);
      setDraft(d);
      setSavedDraft(d);
      setSelectedRoleForMatrix((prev) => rolesRes.data.some((r) => r.key === prev) ? prev : (rolesRes.data.find((r) => r.key !== "SUPERUSER")?.key || rolesRes.data[0]?.key || "ADMIN"));
    } catch (e: unknown) {
      toast.error("Failed to load RBAC data", { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => { void Promise.resolve().then(() => load()); }, [load]);

  const canWriteUsers = hasPermission("users.write");
  const isSuperuser = (me?.role || "").toUpperCase() === "SUPERUSER";

  const deleteUser = async () => {
    if (!deleteUserRow) return;
    if ((deleteUserRow.role || "").toUpperCase() === "SUPERUSER" && deleteUserRow.id !== me?.id) {
      // allow only if backend allows (it blocks last active superuser); UI just confirms.
    }
    setDeletingUser(true);
    try {
      await apiFetch(`/users/${deleteUserRow.id}`, { method: "DELETE" });
      toast.success("User deleted permanently");
      setDeleteUserRow(null);
      if (editUser?.id === deleteUserRow.id) setEditUser(null);
      if (selectedMatrixUserId === deleteUserRow.id) { setSelectedMatrixUserId(""); setMatrixUserPerms(null); }
      await load();
    } catch (e: unknown) {
      toast.error("Failed to delete user", { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setDeletingUser(false);
    }
  };

  const filteredModules = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return RBAC_MODULES.filter((m) => {
      if (!q) return true;
      return [m.label, m.description, m.section, m.route, ...m.permissions.map((p) => p.key)].some((v) => v.toLowerCase().includes(q));
    });
  }, [search]);

  const dirtyRoleKeys = React.useMemo(() => {
    return roles.filter((r) => r.key !== "SUPERUSER").filter((r) => {
      const a = roleKeysFromDraft(draft, r.key).join("|");
      const b = roleKeysFromDraft(savedDraft, r.key).join("|");
      return a !== b;
    }).map((r) => r.key);
  }, [roles, draft, savedDraft]);

  const roleDirty = (roleKey: string) => dirtyRoleKeys.includes(roleKey);

  const createUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await apiFetch("/users", { method: "POST", body: JSON.stringify({ ...form, employeeId: form.employeeId || null }) });
      toast.success("User created");
      setForm({ email: "", password: "", fullName: "", role: "VIEWER", employeeId: "" });
      await load();
    } catch (err: unknown) {
      toast.error("Create failed", { description: err instanceof Error ? err.message : String(err) });
    } finally { setCreating(false); }
  };

  const openEdit = (u: UserRow) => {
    setEditUser(u);
    setEditForm({ fullName: u.fullName, role: u.role, employeeId: u.employeeId || "", isActive: u.isActive, password: "" });
  };

  const saveUser = async () => {
    if (!editUser) return;
    setSavingUser(true);
    try {
      const payload: Record<string, unknown> = {
        fullName: editForm.fullName,
        role: editForm.role,
        employeeId: editForm.employeeId,
        isActive: editForm.isActive,
      };
      if (editForm.password.trim()) payload.password = editForm.password;
      await apiFetch(`/users/${editUser.id}`, { method: "PATCH", body: JSON.stringify(payload) });
      toast.success("User updated");
      setEditUser(null);
      await load();
      if (me?.id === editUser.id) await refreshMe();
    } catch (err: unknown) {
      toast.error("Update failed", { description: err instanceof Error ? err.message : String(err) });
    } finally { setSavingUser(false); }
  };

  const openUserPerms = async (u: UserRow) => {
    setPermUser(u);
    setUserPerms(null);
    setPermSearch("");
    try {
      const res = await apiFetch<{ data: UserPerms }>(`/users/${u.id}/permissions`);
      setUserPerms(res.data);
      const d: Record<string, "inherit" | "grant" | "deny"> = {};
      for (const ov of res.data.overrides) d[ov.permissionKey] = ov.effect === "GRANT" ? "grant" : "deny";
      setOverrideDraft(d);
    } catch (err: unknown) {
      toast.error("Failed to load permissions", { description: err instanceof Error ? err.message : String(err) });
    }
  };

  const saveOverrides = async () => {
    if (!permUser) return;
    setSavingOverrides(true);
    try {
      const payload = Object.entries(overrideDraft)
        .filter(([, v]) => v !== "inherit")
        .map(([permissionKey, v]) => ({ permissionKey, effect: v === "grant" ? "GRANT" : "DENY" }));
      const res = await apiFetch<{ ok: boolean; data: { overrides: UserPerms["overrides"]; effective: string[] } }>(`/users/${permUser.id}/permissions`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      toast.success("User permission overrides saved");
      setUserPerms((prev) => prev ? { ...prev, overrides: res.data.overrides, effective: res.data.effective } : prev);
      if (me?.id === permUser.id) await refreshMe();
    } catch (err: unknown) {
      toast.error("Save failed", { description: err instanceof Error ? err.message : String(err) });
    } finally { setSavingOverrides(false); }
  };

  const loadMatrixUserPerms = React.useCallback(async (userId: string) => {
    if (!userId) { setMatrixUserPerms(null); setMatrixOverrideDraft({}); setMatrixSavedOverrideDraft({}); return; }
    setLoadingMatrixUser(true);
    try {
      const res = await apiFetch<{ data: UserPerms }>(`/users/${userId}/permissions`);
      setMatrixUserPerms(res.data);
      const d: Record<string, "inherit" | "grant" | "deny"> = {};
      for (const ov of res.data.overrides) d[ov.permissionKey] = ov.effect === "GRANT" ? "grant" : "deny";
      setMatrixOverrideDraft(d);
      setMatrixSavedOverrideDraft(d);
    } catch (err: unknown) {
      toast.error("Failed to load user permissions", { description: err instanceof Error ? err.message : String(err) });
      setMatrixUserPerms(null);
      setMatrixOverrideDraft({});
      setMatrixSavedOverrideDraft({});
    } finally { setLoadingMatrixUser(false); }
  }, []);

  React.useEffect(() => {
    if (configMode !== "user" || !selectedMatrixUserId) return;
    void Promise.resolve().then(() => loadMatrixUserPerms(selectedMatrixUserId));
  }, [configMode, selectedMatrixUserId, loadMatrixUserPerms]);

  const selectedMatrixUser = React.useMemo(() => users.find((u) => u.id === selectedMatrixUserId) || null, [users, selectedMatrixUserId]);
  const matrixUserDirty = React.useMemo(() => JSON.stringify(matrixOverrideDraft) !== JSON.stringify(matrixSavedOverrideDraft), [matrixOverrideDraft, matrixSavedOverrideDraft]);
  const isSuperSelectedUser = (selectedMatrixUser?.role || matrixUserPerms?.role || "").toUpperCase() === "SUPERUSER";

  const saveMatrixUserOverrides = async () => {
    if (!selectedMatrixUserId) return;
    setSavingMatrixUser(true);
    try {
      const payload = Object.entries(matrixOverrideDraft)
        .filter(([, v]) => v !== "inherit")
        .map(([permissionKey, v]) => ({ permissionKey, effect: v === "grant" ? "GRANT" : "DENY" }));
      const res = await apiFetch<{ ok: boolean; data: { overrides: UserPerms["overrides"]; effective: string[] } }>(`/users/${selectedMatrixUserId}/permissions`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      const next: Record<string, "inherit" | "grant" | "deny"> = {};
      for (const ov of res.data.overrides) next[ov.permissionKey] = ov.effect === "GRANT" ? "grant" : "deny";
      setMatrixOverrideDraft(next);
      setMatrixSavedOverrideDraft(next);
      setMatrixUserPerms((prev) => prev ? { ...prev, overrides: res.data.overrides, effective: res.data.effective } : prev);
      toast.success("User permissions saved");
      if (me?.id === selectedMatrixUserId) await refreshMe();
    } catch (err: unknown) {
      toast.error("Save failed", { description: err instanceof Error ? err.message : String(err) });
    } finally { setSavingMatrixUser(false); }
  };

  const setMatrixOverride = (key: string, value: "inherit" | "grant" | "deny") => {
    setMatrixOverrideDraft((d) => ({ ...d, [key]: value }));
  };
  const setManyMatrixOverrides = (keys: string[], value: "inherit" | "grant" | "deny") => {
    setMatrixOverrideDraft((d) => {
      const next = { ...d };
      for (const k of keys) next[k] = value;
      return next;
    });
  };

  const createRole = async () => {
    if (!newRole.name.trim()) return;
    setCreatingRole(true);
    try {
      const res = await apiFetch<{ data: RoleRow }>("/rbac/roles", { method: "POST", body: JSON.stringify({ name: newRole.name, description: newRole.description || null, permissions: [] }) });
      toast.success("Role created");
      setRoleDialogOpen(false);
      setNewRole({ name: "", description: "" });
      await load();
      setSelectedRoleForMatrix(res.data.key);
    } catch (err: unknown) {
      toast.error("Role create failed", { description: err instanceof Error ? err.message : String(err) });
    } finally { setCreatingRole(false); }
  };

  const saveRolePermissions = async (roleKey: string) => {
    setSavingRoleKey(roleKey);
    try {
      const payload = { permissions: roleKeysFromDraft(draft, roleKey) };
      await apiFetch(`/rbac/roles/${roleKey}`, { method: "PATCH", body: JSON.stringify(payload) });
      toast.success(`${roleKey} permissions saved`);
      const nextSaved = cloneDraft(savedDraft);
      nextSaved[roleKey] = { ...(draft[roleKey] || {}) };
      setSavedDraft(nextSaved);
      await refreshMe(); // in case current user's role was edited
    } catch (err: unknown) {
      toast.error("Save failed", { description: err instanceof Error ? err.message : String(err) });
    } finally { setSavingRoleKey(null); setConfirmSaveRole(null); }
  };

  const toggleModuleAction = (roleKey: string, action: PermissionAction, moduleId: string, value: boolean) => {
    const key = moduleActionKey(action, moduleId);
    if (!key) return;
    setDraft((d) => setPerm(d, roleKey, key, value));
  };

  const toggleRowAll = (roleKey: string, moduleId: string, value: boolean) => {
    const mod = RBAC_MODULES.find((m) => m.id === moduleId);
    if (!mod) return;
    setDraft((d) => setMany(d, roleKey, mod.permissions.map((p) => p.key), value));
  };

  const toggleColumnAll = (roleKey: string, action: PermissionAction, value: boolean) => {
    const keys = filteredModules.map((m) => moduleActionKey(action, m.id)).filter((k): k is string => !!k);
    setDraft((d) => setMany(d, roleKey, keys, value));
  };

  const setAllForRole = (roleKey: string, value: boolean) => {
    const keys = RBAC_MODULES.flatMap((m) => m.permissions.map((p) => p.key));
    setDraft((d) => setMany(d, roleKey, keys, value));
  };

  if (!hasPermission("users.read")) {
    return <div className="p-6 text-sm text-muted-foreground">You do not have permission to view users.</div>;
  }

  const selectedRole = roles.find((r) => r.key === selectedRoleForMatrix) || roles[0];
  const isSuperRoleSelected = selectedRole?.key === "SUPERUSER";

  return (
    <div className="space-y-4">
      <PageHeader
        title="Users & Roles"
        description="Manage application users, roles, and module-level permissions. Access is enforced on both frontend and backend."
        actions={<Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}><RefreshCw className={cn("mr-1.5 size-3.5", loading && "animate-spin")} />Refresh</Button>}
      />

      <Tabs defaultValue="users" className="space-y-4">
        <TabsList className="bg-card/70">
          <TabsTrigger value="users">Users</TabsTrigger>
          <TabsTrigger value="matrix">Role & Permission Management</TabsTrigger>
        </TabsList>

        <TabsContent value="users" className="space-y-4">
          <div className="grid gap-4 xl:grid-cols-[360px_1fr]">
            <Panel className="p-4">
              <SectionHeading title="Create user" description="Add a new application user and assign a role." />
              <form onSubmit={createUser} className="mt-4 space-y-3">
                <div className="space-y-1.5">
                  <Label className="text-[11px]">Full name</Label>
                  <Input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} required />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-[11px]">Email</Label>
                  <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-[11px]">Temporary password</Label>
                  <div className="relative">
                    <Input type={showCreatePassword ? "text" : "password"} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength={8} className="pr-10" />
                    <button
                      type="button"
                      onClick={() => setShowCreatePassword((v) => !v)}
                      className="absolute inset-y-0 right-0 inline-flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
                      aria-label={showCreatePassword ? "Hide password" : "Show password"}
                      title={showCreatePassword ? "Hide password" : "Show password"}
                    >
                      {showCreatePassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-[11px]">Role</Label>
                  <Select value={form.role} onValueChange={(v) => { if (v) setForm({ ...form, role: v }); }}>
                    <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {roles.filter((r) => r.isActive !== false).map((r) => (
                        <SelectItem key={r.key} value={r.key}>{r.name} ({r.key})</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-[11px]">Employee code (optional)</Label>
                  <Input placeholder="e.g. FKL-001" value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value })} />
                  <p className="text-[10px] text-muted-foreground">Link to a workforce employee record for manager-level data scoping.</p>
                </div>
                <Button type="submit" disabled={!canWriteUsers || creating}>{creating ? "Creating..." : "Create user"}</Button>
              </form>
            </Panel>

            <Panel className="p-4">
              <SectionHeading title="All users" description={loading ? "Loading…" : `${users.length} users`} />
              <div className="mt-4 overflow-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Role</TableHead>
                      <TableHead>Employee</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Last login</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {users.map((u) => {
                      const isSelf = me?.id === u.id;
                      const isSuper = u.role.toUpperCase() === "SUPERUSER";
                      return (
                        <TableRow key={u.id}>
                          <TableCell className="font-medium">
                            <div className="flex items-center gap-2">
                              <span>{u.fullName}</span>
                              {isSelf ? <Badge variant="outline" className="text-[9px]">You</Badge> : null}
                            </div>
                          </TableCell>
                          <TableCell>{u.email}</TableCell>
                          <TableCell>
                            <span className={cn("inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold", isSuper ? "border-primary/30 bg-primary/10 text-primary" : "border-border bg-muted/40 text-foreground")}>
                              {u.role}
                            </span>
                          </TableCell>
                          <TableCell>{u.employeeId || "—"}</TableCell>
                          <TableCell>
                            <span className={cn("text-[11px] font-medium", u.isActive ? "text-success" : "text-muted-foreground")}>{u.isActive ? "Active" : "Inactive"}</span>
                          </TableCell>
                          <TableCell className="text-[11px] text-muted-foreground">{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : "—"}</TableCell>
                          <TableCell>
                            <div className="flex justify-end gap-2">
                              <Button size="sm" variant="outline" disabled={!canWriteUsers} onClick={() => openEdit(u)}>Edit</Button>
                              <Button size="sm" variant="ghost" disabled={!canWriteUsers || isSuper} onClick={() => void openUserPerms(u)} title={isSuper ? "SUPERUSER always has full access" : "Manage per-user overrides"}>
                                <Shield className="size-3.5" />
                              </Button>
                              {isSuperuser && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="text-danger hover:text-danger"
                                  onClick={() => setDeleteUserRow(u)}
                                  disabled={u.id === me?.id}
                                  title={u.id === me?.id ? "You cannot delete your own account" : "Delete user permanently"}
                                >
                                  <Trash2 className="size-4" />
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </Panel>
          </div>
        </TabsContent>

        <TabsContent value="matrix" className="space-y-4">
          <Panel className="p-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <SectionHeading
                title="Role & Permission Management"
                description="Configure module access by role, or set individual user overrides. SUPERUSER always has full access and cannot be restricted."
              />
              <div className="flex flex-wrap items-center gap-2">
                {isSuperuser ? (
                  <Button variant="outline" size="sm" onClick={() => setRoleDialogOpen(true)}><Plus className="mr-1.5 size-3.5" />Create custom role</Button>
                ) : null}
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-border/60 bg-muted/20 p-0.5">
                <button
                  type="button"
                  className={cn("rounded-md px-3 py-1.5 text-[11px] font-medium transition-colors", configMode === "role" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
                  onClick={() => setConfigMode("role")}
                >
                  Role-based access
                </button>
                <button
                  type="button"
                  className={cn("rounded-md px-3 py-1.5 text-[11px] font-medium transition-colors", configMode === "user" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
                  onClick={() => setConfigMode("user")}
                >
                  Individual user access
                </button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {configMode === "role" ? "Configure permissions for an entire role." : "Configure per-user overrides (Allow/Deny/Inherit from role)."}
              </p>
            </div>

            <div className="mt-4 grid gap-3 lg:grid-cols-[280px_1fr_auto]">
              <div className="space-y-1.5">
                {configMode === "role" ? (
                  <>
                    <Label className="text-[11px]">Role to configure</Label>
                    <Select value={selectedRoleForMatrix} onValueChange={(v) => { if (v) setSelectedRoleForMatrix(v); }}>
                      <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {roles.map((r) => <SelectItem key={r.key} value={r.key}>{r.name} ({r.key})</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </>
                ) : (
                  <>
                    <Label className="text-[11px]">Select user (active users)</Label>
                    <Select value={selectedMatrixUserId} onValueChange={(v) => { if (v) setSelectedMatrixUserId(v); }}>
                      <SelectTrigger className="w-full"><SelectValue placeholder="Choose a user..." /></SelectTrigger>
                      <SelectContent>
                        {users.filter((u) => u.isActive).map((u) => (
                          <SelectItem key={u.id} value={u.id}>
                            {u.fullName} — {u.role}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      placeholder="Filter users by name/email..."
                      value={matrixUserSearch}
                      onChange={(e) => setMatrixUserSearch(e.target.value)}
                      className="h-8 text-[11px]"
                    />
                    {matrixUserSearch.trim() ? (
                      <div className="max-h-28 overflow-auto rounded-md border border-border/60 bg-background/80">
                        {users
                          .filter((u) => u.isActive && `${u.fullName} ${u.email} ${u.role}`.toLowerCase().includes(matrixUserSearch.toLowerCase()))
                          .slice(0, 8)
                          .map((u) => (
                            <button
                              key={u.id}
                              type="button"
                              className={cn("flex w-full items-start gap-2 px-2.5 py-2 text-left hover:bg-muted/40", selectedMatrixUserId === u.id && "bg-primary/5")}
                              onClick={() => setSelectedMatrixUserId(u.id)}
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[11px] font-medium text-foreground">{u.fullName}</span>
                                <span className="block truncate text-[10px] text-muted-foreground">{u.email}</span>
                              </span>
                              <span className="shrink-0 text-[9px] font-semibold text-muted-foreground">{u.role}</span>
                            </button>
                          ))}
                      </div>
                    ) : null}
                  </>
                )}
              </div>
              <div className="space-y-1.5">
                <Label className="text-[11px]">Search modules</Label>
                <Input placeholder="Search module or permission..." value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <div className="flex items-end gap-2">
                {configMode === "role" ? (
                  <>
                    <Button variant="outline" size="sm" onClick={() => selectedRole && setAllForRole(selectedRole.key, true)} disabled={!isSuperuser || isSuperRoleSelected}>Select all</Button>
                    <Button variant="outline" size="sm" onClick={() => selectedRole && setAllForRole(selectedRole.key, false)} disabled={!isSuperuser || isSuperRoleSelected}>Clear all</Button>
                  </>
                ) : (
                  <>
                    <Button variant="outline" size="sm" onClick={() => setManyMatrixOverrides(RBAC_MODULES.filter((m) => !m.superuserOnly).flatMap((m) => m.permissions.map((p) => p.key)), "grant")} disabled={!isSuperuser || !selectedMatrixUser || isSuperSelectedUser || loadingMatrixUser}>Grant all</Button>
                    <Button variant="outline" size="sm" onClick={() => setManyMatrixOverrides(RBAC_MODULES.filter((m) => !m.superuserOnly).flatMap((m) => m.permissions.map((p) => p.key)), "inherit")} disabled={!isSuperuser || !selectedMatrixUser || isSuperSelectedUser || loadingMatrixUser}>Clear overrides</Button>
                  </>
                )}
              </div>
            </div>

            {configMode === "role" && selectedRole ? (
              <div className="mt-4 rounded-xl border border-border/60 bg-muted/15 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-foreground">{selectedRole.name} <span className="text-muted-foreground">({selectedRole.key})</span></p>
                    <p className="text-[11px] text-muted-foreground">{selectedRole.description || "No description"} {selectedRole.isSystem ? "· System role" : "· Custom role"}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {isSuperRoleSelected ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2.5 py-1 text-[10px] font-semibold text-primary"><ShieldAlert className="size-3" />Full access (locked)</span>
                    ) : roleDirty(selectedRole.key) ? (
                      <span className="rounded-full border border-warning/30 bg-warning/10 px-2.5 py-1 text-[10px] font-semibold text-foreground">Unsaved changes</span>
                    ) : (
                      <span className="rounded-full border border-border bg-background px-2.5 py-1 text-[10px] font-medium text-muted-foreground">Saved</span>
                    )}
                    <Button size="sm" onClick={() => setConfirmSaveRole(selectedRole.key)} disabled={!isSuperuser || isSuperRoleSelected || !roleDirty(selectedRole.key) || savingRoleKey === selectedRole.key}>
                      <Save className="mr-1.5 size-3.5" />{savingRoleKey === selectedRole.key ? "Saving..." : "Save changes"}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setDraft((d) => ({ ...cloneDraft(d), [selectedRole.key]: { ...(savedDraft[selectedRole.key] || {}) } }))} disabled={!roleDirty(selectedRole.key) || savingRoleKey === selectedRole.key}>Cancel</Button>
                  </div>
                </div>
              </div>
            ) : null}

            {configMode === "user" ? (
              <div className="mt-4 rounded-xl border border-border/60 bg-muted/15 p-3">
                {!selectedMatrixUser ? (
                  <p className="text-sm text-muted-foreground">Select an active user to view and configure individual permission overrides.</p>
                ) : loadingMatrixUser || !matrixUserPerms ? (
                  <p className="text-sm text-muted-foreground">Loading user permissions…</p>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-foreground">
                          {selectedMatrixUser.fullName} <span className="text-muted-foreground">({selectedMatrixUser.email})</span>
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Assigned role: <span className="font-medium text-foreground/80">{matrixUserPerms.role}</span>
                          <span className="mx-1.5 text-muted-foreground/50">·</span>
                          Status: <span className={cn("font-medium", selectedMatrixUser.isActive ? "text-success" : "text-muted-foreground")}>{selectedMatrixUser.isActive ? "Active" : "Inactive"}</span>
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {isSuperSelectedUser ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2.5 py-1 text-[10px] font-semibold text-primary"><ShieldAlert className="size-3" />SUPERUSER (full access)</span>
                        ) : matrixUserDirty ? (
                          <span className="rounded-full border border-warning/30 bg-warning/10 px-2.5 py-1 text-[10px] font-semibold text-foreground">Unsaved changes</span>
                        ) : (
                          <span className="rounded-full border border-border bg-background px-2.5 py-1 text-[10px] font-medium text-muted-foreground">Saved</span>
                        )}
                        <Button size="sm" onClick={() => void saveMatrixUserOverrides()} disabled={!isSuperuser || !selectedMatrixUser || isSuperSelectedUser || !matrixUserDirty || savingMatrixUser}>
                          <Save className="mr-1.5 size-3.5" />{savingMatrixUser ? "Saving..." : "Save changes"}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setMatrixOverrideDraft({ ...matrixSavedOverrideDraft })} disabled={!matrixUserDirty || savingMatrixUser}>Cancel</Button>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="rounded-full border border-border/70 bg-background/70 px-2.5 py-1 text-muted-foreground">Role defaults: <span className="font-semibold text-foreground">{matrixUserPerms.defaults.length}</span></span>
                      <span className="rounded-full border border-border/70 bg-background/70 px-2.5 py-1 text-muted-foreground">Individual overrides: <span className="font-semibold text-foreground">{matrixUserPerms.overrides.length}</span></span>
                      <span className="rounded-full border border-primary/20 bg-primary/10 px-2.5 py-1 text-primary">Effective permissions: <span className="font-semibold">{matrixUserPerms.effective.length}</span></span>
                      <span className="ml-auto inline-flex items-center gap-3 text-[10px] text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-emerald-600" />Granted</span>
                        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-danger" />Denied</span>
                        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-muted-foreground/40" />Inherited</span>
                      </span>
                    </div>
                  </div>
                )}
              </div>
            ) : null}

            <div className="mt-4 overflow-auto rounded-xl border border-border/60">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/20">
                    <TableHead className="min-w-[220px]">Module</TableHead>
                    {PERMISSION_ACTIONS.map((a) => {
                      const userMode = configMode === "user";
                      const colKeys = filteredModules.map((m) => moduleActionKey(a.action, m.id)).filter((k): k is string => !!k);
                      const allAllowed = userMode && colKeys.length > 0 && colKeys.every((k) => (matrixOverrideDraft[k] || "inherit") === "grant");
                      return (
                        <TableHead key={a.action} className="text-center">
                          <div className="flex flex-col items-center gap-1">
                            <span>{a.label}</span>
                            {userMode ? (
                              <button
                                type="button"
                                className="text-[9px] font-medium text-primary hover:underline disabled:text-muted-foreground"
                                disabled={!isSuperuser || !selectedMatrixUser || isSuperSelectedUser || loadingMatrixUser}
                                onClick={() => setManyMatrixOverrides(colKeys, allAllowed ? "inherit" : "grant")}
                              >
                                {allAllowed ? "Reset" : "Allow all"}
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="text-[9px] font-medium text-primary hover:underline disabled:text-muted-foreground"
                                disabled={!isSuperuser || isSuperRoleSelected || !selectedRole}
                                onClick={() => selectedRole && toggleColumnAll(selectedRole.key, a.action, !filteredModules.every((m) => { const k = moduleActionKey(a.action, m.id); return !k || hasPerm(draft, selectedRole.key, k); }))}
                              >
                                Toggle all
                              </button>
                            )}
                          </div>
                        </TableHead>
                      );
                    })}
                    <TableHead className="text-center">Row</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredModules.map((mod) => {
                    const rowKeys = mod.permissions.map((p) => p.key);
                    const allOn = !!selectedRole && rowKeys.every((k) => hasPerm(draft, selectedRole.key, k));
                    const rowAllAllowed = rowKeys.length > 0 && rowKeys.every((k) => (matrixOverrideDraft[k] || "inherit") === "grant");
                    return (
                      <TableRow key={mod.id} className="hover:bg-muted/10">
                        <TableCell>
                          <div>
                            <p className="font-medium text-foreground">{mod.label}</p>
                            <p className="text-[10px] text-muted-foreground">{mod.section} · {mod.route}</p>
                          </div>
                        </TableCell>
                        {PERMISSION_ACTIONS.map((a) => {
                          const key = moduleActionKey(a.action, mod.id);
                          if (!key) return <TableCell key={a.action} className="text-center text-muted-foreground/40">—</TableCell>;

                          if (configMode === "user") {
                            const overrideVal = matrixOverrideDraft[key] || "inherit";
                            const inRole = matrixUserPerms?.defaults.includes(key) ?? false;
                            const effective = isSuperSelectedUser
                              ? true
                              : overrideVal === "grant"
                                ? true
                                : overrideVal === "deny"
                                  ? false
                                  : inRole;
                            const locked = isSuperSelectedUser || !selectedMatrixUser || !isSuperuser || loadingMatrixUser;
                            const stateLabel = isSuperSelectedUser
                              ? "Full access"
                              : overrideVal === "grant"
                                ? "Allowed (override)"
                                : overrideVal === "deny"
                                  ? "Denied (override)"
                                  : "Role default";
                            const stateTone = effective ? "text-emerald-700" : "text-danger";
                            const dotTone = effective ? "bg-emerald-600" : "bg-danger";
                            return (
                              <TableCell key={a.action} className="text-center">
                                <div className="flex flex-col items-center gap-1">
                                  <Select
                                    value={isSuperSelectedUser ? "grant" : (overrideVal === "inherit" ? (inRole ? "grant" : "deny") : overrideVal)}
                                    onValueChange={(v) => { if (!locked && (v === "grant" || v === "deny")) setMatrixOverride(key, v); }}
                                  >
                                    <SelectTrigger
                                      className={cn(
                                        "h-8 w-[112px] justify-between px-2 text-[10px]",
                                        (isSuperSelectedUser ? "grant" : (overrideVal === "inherit" ? (inRole ? "grant" : "deny") : overrideVal)) === "grant" && "border-emerald-300/70 bg-emerald-50/50 text-emerald-800",
                                        (isSuperSelectedUser ? "grant" : (overrideVal === "inherit" ? (inRole ? "grant" : "deny") : overrideVal)) === "deny" && "border-danger/30 bg-danger/5 text-danger",
                                      )}
                                      disabled={locked}
                                      aria-label={`${selectedMatrixUser?.fullName || "User"} ${a.label} ${mod.label}`}
                                    >
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent alignItemWithTrigger={false} align="center" className="min-w-[120px]">
                                      <SelectItem value="grant">Allow</SelectItem>
                                      <SelectItem value="deny">Deny</SelectItem>
                                    </SelectContent>
                                  </Select>
                                  <span className={cn("inline-flex items-center gap-1 text-[9px]", stateTone)}>
                                    <span className={cn("size-1.5 rounded-full", dotTone)} />
                                    {stateLabel}
                                  </span>
                                </div>
                              </TableCell>
                            );
                          }

                          const checked = selectedRole ? hasPerm(draft, selectedRole.key, key) : false;
                          return (
                            <TableCell key={a.action} className="text-center">
                              <div className="flex justify-center">
                                <Checkbox
                                  checked={isSuperRoleSelected ? true : checked}
                                  disabled={!isSuperuser || isSuperRoleSelected || !selectedRole}
                                  onCheckedChange={(v) => selectedRole && toggleModuleAction(selectedRole.key, a.action, mod.id, !!v)}
                                  aria-label={`${selectedRole?.name || "Role"} ${a.label} ${mod.label}`}
                                />
                              </div>
                            </TableCell>
                          );
                        })}
                        <TableCell className="text-center">
                          {configMode === "user" ? (
                            <button
                              type="button"
                              className="text-[10px] font-medium text-primary hover:underline disabled:text-muted-foreground"
                              disabled={!isSuperuser || !selectedMatrixUser || isSuperSelectedUser || loadingMatrixUser}
                              onClick={() => setManyMatrixOverrides(rowKeys, rowAllAllowed ? "inherit" : "grant")}
                            >
                              {rowAllAllowed ? "Reset" : "Allow all"}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="text-[10px] font-medium text-primary hover:underline disabled:text-muted-foreground"
                              disabled={!isSuperuser || isSuperRoleSelected || !selectedRole}
                              onClick={() => selectedRole && toggleRowAll(selectedRole.key, mod.id, !allOn)}
                            >
                              {allOn ? "Clear" : "All"}
                            </button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            <p className="mt-3 text-[10px] leading-relaxed text-muted-foreground">
              Notes: Permissions are enforced by backend APIs. Sidebar visibility and route access follow these permissions. “Edit”/“Create” in this matrix map to the underlying write permission where the module uses a single write scope.
            </p>
          </Panel>

          <Panel className="p-4">
            <SectionHeading title="Role summary" description="Current configured roles in the system." />
            <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {roles.map((r) => (
                <div key={r.key} className={cn("rounded-xl border p-3", r.key === "SUPERUSER" ? "border-primary/25 bg-primary/[0.04]" : "border-border/60 bg-card/60")}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold">{r.name}</p>
                    {r.isSystem ? <Badge variant="outline" className="text-[9px]">System</Badge> : <Badge variant="outline" className="text-[9px]">Custom</Badge>}
                  </div>
                  <p className="mt-1 text-[10px] text-muted-foreground">{r.key}</p>
                  <p className="mt-2 text-[11px] text-muted-foreground">{r.key === "SUPERUSER" ? "All permissions (always full access)" : `${r.permissions.length} permissions granted`}</p>
                </div>
              ))}
            </div>
          </Panel>
        </TabsContent>
      </Tabs>

      {/* Edit user dialog */}
      <Dialog open={!!editUser} onOpenChange={(o) => !o && setEditUser(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit user</DialogTitle>
            <DialogDescription>Update role, status, employee link, or reset password. Changes are audited.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5"><Label>Full name</Label><Input value={editForm.fullName} onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })} /></div>
            <div className="space-y-1.5">
              <Label>Role</Label>
              <Select value={editForm.role} onValueChange={(v) => { if (v) setEditForm({ ...editForm, role: v }); }}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {roles.filter((r) => r.isActive !== false).map((r) => <SelectItem key={r.key} value={r.key}>{r.name} ({r.key})</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5"><Label>Employee code (optional)</Label><Input value={editForm.employeeId} onChange={(e) => setEditForm({ ...editForm, employeeId: e.target.value })} placeholder="e.g. FKL-001" /></div>
            <div className="space-y-1.5">
              <Label>Reset password (optional)</Label>
              <div className="relative">
                <Input type={showEditPassword ? "text" : "password"} value={editForm.password} onChange={(e) => setEditForm({ ...editForm, password: e.target.value })} placeholder="Leave blank to keep current password" className="pr-10" />
                <button
                  type="button"
                  onClick={() => setShowEditPassword((v) => !v)}
                  className="absolute inset-y-0 right-0 inline-flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
                  aria-label={showEditPassword ? "Hide password" : "Show password"}
                  title={showEditPassword ? "Hide password" : "Show password"}
                >
                  {showEditPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={editForm.isActive} onCheckedChange={(v) => setEditForm({ ...editForm, isActive: !!v })} disabled={editUser?.id === me?.id} />
              <span>Active account {editUser?.id === me?.id ? <span className="text-muted-foreground">(you cannot deactivate yourself)</span> : null}</span>
            </label>
            {editUser?.role?.toUpperCase() === "SUPERUSER" ? <p className="text-[11px] text-muted-foreground">Superuser protections apply: the last active superuser cannot be demoted or deactivated.</p> : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditUser(null)}>Cancel</Button>
            <Button onClick={() => void saveUser()} disabled={!canWriteUsers || savingUser}>{savingUser ? "Saving..." : "Save changes"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Per-user overrides dialog */}
      <Dialog open={!!permUser} onOpenChange={(o) => { if (!o) { setPermUser(null); setPermSearch(""); } }}>
        <DialogContent className="flex max-h-[calc(100dvh-2rem)] w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[920px]">
          <DialogHeader className="shrink-0 border-b border-border/60 px-5 py-4 pr-12">
            <DialogTitle>User permission overrides</DialogTitle>
            <DialogDescription className="mt-1 text-[12px] leading-relaxed">
              {permUser ? (
                <>
                  <span className="font-medium text-foreground/80">{permUser.fullName}</span>
                  <span className="text-muted-foreground"> ({permUser.email})</span>
                  <span className="mx-1.5 text-muted-foreground/60">·</span>
                  <span className="text-muted-foreground">Role: </span>
                  <span className="font-medium text-foreground/80">{permUser.role}</span>
                  <span className="mx-1.5 text-muted-foreground/60">·</span>
                </>
              ) : null}
              Overrides apply on top of role permissions. Use sparingly.
            </DialogDescription>
          </DialogHeader>

          {!userPerms ? (
            <div className="flex min-h-[220px] items-center justify-center px-5 py-10 text-sm text-muted-foreground">
              Loading permissions…
            </div>
          ) : (
            (() => {
              const q = permSearch.trim().toLowerCase();
              const filteredPermissions = permissions.filter(
                (p) => !q || [p.key, p.description, p.category].join(" ").toLowerCase().includes(q),
              );
              return (
                <>
                  <div className="shrink-0 space-y-3 border-b border-border/50 bg-muted/10 px-5 py-3">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="rounded-full border border-border/70 bg-background/70 px-2.5 py-1 text-muted-foreground">
                        Role defaults: <span className="font-semibold text-foreground">{userPerms.defaults.length}</span>
                      </span>
                      <span className="rounded-full border border-border/70 bg-background/70 px-2.5 py-1 text-muted-foreground">
                        Overrides: <span className="font-semibold text-foreground">{userPerms.overrides.length}</span>
                      </span>
                      <span className="rounded-full border border-primary/20 bg-primary/10 px-2.5 py-1 text-primary">
                        Effective: <span className="font-semibold">{userPerms.effective.length}</span>
                      </span>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <Input
                        placeholder="Search permissions by key, description, or category..."
                        value={permSearch}
                        onChange={(e) => setPermSearch(e.target.value)}
                        className="h-9 w-full bg-background/80"
                        aria-label="Search permissions"
                      />
                      <p className="shrink-0 text-[11px] text-muted-foreground">
                        Showing <span className="font-medium text-foreground">{filteredPermissions.length}</span> of {permissions.length}
                      </p>
                    </div>
                  </div>

                  <div className="min-h-0 flex-1 overflow-auto px-5 py-3">
                    <div className="min-w-[700px] overflow-hidden rounded-xl border border-border/60 bg-card/30">
                      <table className="w-full table-fixed border-collapse text-left">
                        <colgroup>
                          <col style={{ width: "46%" }} />
                          <col style={{ width: "18%" }} />
                          <col style={{ width: "16%" }} />
                          <col style={{ width: "20%" }} />
                        </colgroup>
                        <thead className="sticky top-0 z-10">
                          <tr className="border-b border-border/60 bg-muted/50 backdrop-blur-sm">
                            <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Permission</th>
                            <th className="px-3 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Category</th>
                            <th className="px-3 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Role Default</th>
                            <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Override</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredPermissions.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="px-4 py-10 text-center text-sm text-muted-foreground">
                                No permissions match “{permSearch.trim()}”.
                              </td>
                            </tr>
                          ) : (
                            filteredPermissions.map((p) => {
                              const inRole = userPerms.defaults.includes(p.key);
                              const val = overrideDraft[p.key] || "inherit";
                              return (
                                <tr key={p.key} className="border-b border-border/40 align-middle transition-colors last:border-b-0 hover:bg-muted/20">
                                  <td className="px-4 py-3">
                                    <div className="min-w-0 space-y-0.5">
                                      <p className="break-words text-[12px] font-medium leading-5 text-foreground">{p.key}</p>
                                      <p className="break-words text-[11px] leading-4 text-muted-foreground">{p.description}</p>
                                    </div>
                                  </td>
                                  <td className="px-3 py-3">
                                    <span className="inline-flex max-w-full rounded-md bg-muted/50 px-2 py-1 text-[10px] font-medium leading-4 text-muted-foreground ring-1 ring-inset ring-border/50">
                                      <span className="truncate">{p.category}</span>
                                    </span>
                                  </td>
                                  <td className="px-3 py-3">
                                    {inRole ? (
                                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700">
                                        <span className="size-1.5 rounded-full bg-emerald-600" aria-hidden="true" />
                                        Granted
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                                        <span className="size-1.5 rounded-full bg-muted-foreground/40" aria-hidden="true" />
                                        Not Granted
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-4 py-3">
                                    <Select
                                      value={val === "inherit" ? (inRole ? "grant" : "deny") : val}
                                      onValueChange={(v) => {
                                        if (v === "grant" || v === "deny") {
                                          setOverrideDraft((d) => ({ ...d, [p.key]: v }));
                                        }
                                      }}
                                    >
                                      <SelectTrigger
                                        className={cn(
                                          "h-9 w-full min-w-[132px] bg-background/80",
                                          (val === "inherit" ? (inRole ? "grant" : "deny") : val) === "grant" && "border-emerald-300/70 text-emerald-800",
                                          (val === "inherit" ? (inRole ? "grant" : "deny") : val) === "deny" && "border-danger/30 text-danger",
                                        )}
                                        aria-label={`Permission for ${p.key}`}
                                      >
                                        <SelectValue />
                                      </SelectTrigger>
                                      <SelectContent alignItemWithTrigger={false} align="start" className="min-w-[140px]">
                                        <SelectItem value="grant">Allow</SelectItem>
                                        <SelectItem value="deny">Deny</SelectItem>
                                      </SelectContent>
                                    </Select>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              );
            })()
          )}

          <DialogFooter className="m-0 shrink-0 flex-row items-center justify-between gap-3 border-t border-border/60 bg-muted/20 px-5 py-3 sm:justify-between">
            <p className="text-[11px] text-muted-foreground">
              {userPerms ? `${userPerms.overrides.length} override${userPerms.overrides.length === 1 ? "" : "s"} configured` : "Select a user to manage overrides."}
            </p>
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={() => { setPermUser(null); setPermSearch(""); }}>Close</Button>
              <Button onClick={() => void saveOverrides()} disabled={!canWriteUsers || savingOverrides || !userPerms}>
                {savingOverrides ? "Saving..." : "Save Overrides"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create role dialog */}
      <Dialog open={roleDialogOpen} onOpenChange={setRoleDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create custom role</DialogTitle>
            <DialogDescription>Create a role with a name and description. Configure its permissions in the matrix after creation.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5"><Label>Role name</Label><Input value={newRole.name} onChange={(e) => setNewRole({ ...newRole, name: e.target.value })} placeholder="e.g. Project Manager" /></div>
            <div className="space-y-1.5"><Label>Description (optional)</Label><Input value={newRole.description} onChange={(e) => setNewRole({ ...newRole, description: e.target.value })} placeholder="What this role can do" /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRoleDialogOpen(false)}>Cancel</Button>
            <Button onClick={() => void createRole()} disabled={!isSuperuser || creatingRole || !newRole.name.trim()}>{creatingRole ? "Creating..." : "Create role"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm save role */}
      <Dialog open={!!confirmSaveRole} onOpenChange={(o) => !o && setConfirmSaveRole(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Apply permission changes?</DialogTitle>
            <DialogDescription>
              This will update permissions for role <span className="font-semibold text-foreground">{confirmSaveRole}</span>. Users with this role will gain/lose access based on the new settings.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmSaveRole(null)}>Cancel</Button>
            <Button onClick={() => confirmSaveRole && void saveRolePermissions(confirmSaveRole)} disabled={!confirmSaveRole || savingRoleKey === confirmSaveRole}>Confirm & save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete user (superadmin only) */}
      <Dialog open={!!deleteUserRow} onOpenChange={(o) => { if (!o && !deletingUser) setDeleteUserRow(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete user permanently?</DialogTitle>
            <DialogDescription>
              This will permanently remove the user from the database. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          {deleteUserRow && (
            <div className="rounded-lg border border-danger/20 bg-danger/5 p-3 text-sm">
              <p className="font-medium text-foreground">{deleteUserRow.fullName}</p>
              <p className="text-muted-foreground">{deleteUserRow.email}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">Role: {deleteUserRow.role}</p>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteUserRow(null)} disabled={deletingUser}>Cancel</Button>
            <Button variant="destructive" onClick={() => void deleteUser()} disabled={deletingUser || !isSuperuser || deleteUserRow?.id === me?.id}>
              {deletingUser ? "Deleting..." : "Delete permanently"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
