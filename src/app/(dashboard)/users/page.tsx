"use client";

import * as React from "react";
import { toast } from "sonner";
import { PageHeader, Panel, SectionHeading } from "@/components/dashboard/page-header";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiFetch } from "@/lib/api/client";
import { useAuth } from "@/components/providers/auth-provider";

type UserRow = { id: string; email: string; fullName: string; role: string; isActive: boolean; employeeId: string | null; lastLoginAt: string | null };

export default function UsersPage() {
  const { hasPermission } = useAuth();
  const [users, setUsers] = React.useState<UserRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [form, setForm] = React.useState({ email: "", password: "", fullName: "", role: "VIEWER", employeeId: "" });

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ data: UserRow[] }>("/users");
      setUsers(res.data);
    } catch (e: unknown) {
      toast.error("Failed to load users", { description: e instanceof Error ? e.message : String(e) });
    } finally { setLoading(false); }
  }, []);

  React.useEffect(() => {
    void (async () => { await load(); })();
  }, [load]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/users", { method: "POST", body: JSON.stringify({ ...form, employeeId: form.employeeId || null }) });
      toast.success("User created");
      setForm({ email: "", password: "", fullName: "", role: "VIEWER", employeeId: "" });
      await load();
    } catch (err: unknown) { toast.error("Create failed", { description: err instanceof Error ? err.message : String(err) }); }
  };

  const toggleActive = async (u: UserRow) => {
    try {
      await apiFetch(`/users/${u.id}`, { method: "PATCH", body: JSON.stringify({ isActive: !u.isActive }) });
      await load();
    } catch (err: unknown) { toast.error("Update failed", { description: err instanceof Error ? err.message : String(err) }); }
  };

  if (!hasPermission("users.read")) {
    return <div className="p-6 text-sm text-muted-foreground">You do not have permission to view users.</div>;
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Users & Roles" description="Manage application users, roles, and access. Changes are enforced server-side." />
      <div className="grid gap-4 xl:grid-cols-[360px_1fr]">
        <Panel className="p-4">
          <SectionHeading title="Create user" description="Add a new application user." />
          <form onSubmit={create} className="mt-4 space-y-3">
            <input className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" placeholder="Full name" value={form.fullName} onChange={(e)=>setForm({...form, fullName:e.target.value})} required />
            <input className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" placeholder="Email" type="email" value={form.email} onChange={(e)=>setForm({...form, email:e.target.value})} required />
            <input className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" placeholder="Temporary password" type="password" value={form.password} onChange={(e)=>setForm({...form, password:e.target.value})} required />
            <select className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" value={form.role} onChange={(e)=>setForm({...form, role:e.target.value})}>
              <option value="VIEWER">VIEWER</option><option value="ADMIN">ADMIN</option><option value="SUPERUSER">SUPERUSER</option>
            </select>
            <input className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" placeholder="Employee code (optional, e.g. FKL-001)" value={form.employeeId} onChange={(e)=>setForm({...form, employeeId:e.target.value})} />
            <Button type="submit" disabled={!hasPermission("users.write")}>Create user</Button>
          </form>
        </Panel>
        <Panel className="p-4">
          <SectionHeading title="All users" description={loading ? "Loading…" : `${users.length} users`} />
          <div className="mt-4 overflow-auto">
            <Table>
              <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Email</TableHead><TableHead>Role</TableHead><TableHead>Employee</TableHead><TableHead>Status</TableHead><TableHead>Last login</TableHead><TableHead></TableHead></TableRow></TableHeader>
              <TableBody>
                {users.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell className="font-medium">{u.fullName}</TableCell>
                    <TableCell>{u.email}</TableCell>
                    <TableCell>{u.role}</TableCell>
                    <TableCell>{u.employeeId || "—"}</TableCell>
                    <TableCell>{u.isActive ? "Active" : "Inactive"}</TableCell>
                    <TableCell>{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : "—"}</TableCell>
                    <TableCell><Button size="sm" variant="outline" disabled={!hasPermission("users.write")} onClick={() => void toggleActive(u)}>{u.isActive ? "Deactivate" : "Activate"}</Button></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Panel>
      </div>
    </div>
  );
}
