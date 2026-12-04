"use client";

import * as React from "react";
import { toast } from "sonner";
import { PageHeader, Panel, SectionHeading } from "@/components/dashboard/page-header";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiFetch } from "@/lib/api/client";
import { useAuth } from "@/components/providers/auth-provider";

type AuditRow = { id: number; actorEmail: string | null; action: string; entityType: string; entityId: string | null; createdAt: string | null };

export default function AuditPage() {
  const { hasPermission } = useAuth();
  const [rows, setRows] = React.useState<AuditRow[]>([]);
  const [loading, setLoading] = React.useState(true);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ data: AuditRow[] }>("/audit-logs?limit=200");
      setRows(res.data);
    } catch (e: unknown) {
      toast.error("Failed to load audit logs", { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void (async () => { await load(); })();
  }, [load]);

  if (!hasPermission("audit.read")) {
    return <div className="p-6 text-sm text-muted-foreground">You do not have permission to view audit logs.</div>;
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Audit Log" description="Read-only record of creates, updates, deletes, imports, exports, and auth events." />
      <Panel className="p-4">
        <SectionHeading title="Recent activity" description={loading ? "Loading…" : `${rows.length} records`} action={<Button variant="outline" onClick={() => void load()}>Refresh</Button>} />
        <div className="mt-4 overflow-auto">
          <Table>
            <TableHeader><TableRow><TableHead>Time</TableHead><TableHead>Actor</TableHead><TableHead>Action</TableHead><TableHead>Entity</TableHead><TableHead>Entity ID</TableHead></TableRow></TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>{r.createdAt ? new Date(r.createdAt).toLocaleString() : "—"}</TableCell>
                  <TableCell>{r.actorEmail || "—"}</TableCell>
                  <TableCell>{r.action}</TableCell>
                  <TableCell>{r.entityType}</TableCell>
                  <TableCell className="font-mono text-xs">{r.entityId || "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Panel>
    </div>
  );
}
