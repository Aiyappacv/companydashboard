"use client";

import * as React from "react";
import Link from "next/link";
import { Users, UserCheck, UserX, Clock, AlertTriangle, BadgeCheck, Copy, ThumbsUp, ThumbsDown } from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import { notifyDashboardDataChanged } from "@/lib/data-events";
import { PageHeader, Panel } from "@/components/dashboard/page-header";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

type ContractorRow = {
  employeeId: string;
  employeeDbId: string;
  employeeName: string;
  designation: string;
  currentProject: string;
  currentProjectId: string | null;
  projectManager: string;
  contractStartDate: string;
  contractEndDate: string;
  contractDurationDays: number;
  daysRemaining: number;
  contractStatus: string;
  extensionStatus: string;
  rehireEligibility: string;
  employmentLifecycle: string;
};

type Summary = {
  totalContractors: number;
  activeContractors: number;
  inactiveContractors: number;
  expiringIn15Days: number;
  expiringIn7Days: number;
  awaitingExtensionDecision: number;
  extendedContractors: number;
  duplicateProjectAssignments: number;
  eligibleForRehire: number;
  notEligibleForRehire: number;
};

type ContractorDetails = {
  employeeId: string;
  employeeName: string;
  designation: string;
  employmentLifecycle: string;
  contract: {
    startDate: string | null;
    endDate: string | null;
    initialEndDate?: string | null;
    extensionStatus: string;
    rehireEligible: boolean | null;
    rehireReliable: boolean | null;
    rehireRecommendation: string | null;
    rehireComments: string | null;
  } | null;
  lastFiveProjects: Array<{
    projectName: string;
    client: string;
    projectManager: string;
    startDate: string;
    endDate: string | null;
    assignmentStatus: string;
  }>;
  closure: {
    lastWorkingDate: string | null;
    contractClosureDate: string | null;
    reasonCode: string | null;
    reasonOtherComment: string | null;
    reliableResource: boolean | null;
    rehireEligible: boolean | null;
    rehireRecommendation: string | null;
    adminComments: string | null;
  } | null;
};

function statusBadge(status: string) {
  const s = status.toUpperCase();
  if (s === "ACTIVE") return <Badge className="bg-emerald-100 text-emerald-800">Active</Badge>;
  if (s === "EXPIRING_SOON") return <Badge className="bg-amber-100 text-amber-800">Expiring Soon</Badge>;
  if (s === "CRITICAL" || s === "HIGH") return <Badge className="bg-red-100 text-red-800">High</Badge>;
  if (s === "EXTENDED") return <Badge className="bg-blue-100 text-blue-800">Extended</Badge>;
  if (s === "EXPIRED") return <Badge className="bg-gray-100 text-gray-800">Expired</Badge>;
  if (s === "INACTIVE") return <Badge className="bg-gray-100 text-gray-800">Inactive</Badge>;
  return <Badge className="bg-gray-50 text-gray-700">{status}</Badge>;
}

export default function ContractorsPage() {
  const [summary, setSummary] = React.useState<Summary | null>(null);
  const [rows, setRows] = React.useState<ContractorRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<string>("all");
  const [selected, setSelected] = React.useState<string | null>(null);
  const [details, setDetails] = React.useState<ContractorDetails | null>(null);
  const [detailsLoading, setDetailsLoading] = React.useState(false);
  const [closeForm, setCloseForm] = React.useState({ lastWorkingDate: "", contractClosureDate: "", reasonCode: "PROJECT_COMPLETION", reasonOtherComment: "", reliableResource: false, rehireEligible: false, rehireRecommendation: "", adminComments: "" });

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const [s, r] = await Promise.all([
          apiFetch<{ data: Summary }>("/contractors/summary"),
          apiFetch<{ data: ContractorRow[] }>("/contractors"),
        ]);
        if (!cancelled) {
          setSummary(s.data);
          setRows(r.data || []);
        }
      } catch (e) {
        if (!cancelled) {
          console.error(e);
          setSummary(null);
          setRows([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const loadDetails = React.useCallback(async (employeeId: string) => {
    setDetailsLoading(true);
    setDetails(null);
    try {
      const res = await apiFetch<{ data: ContractorDetails }>(`/contractors/${encodeURIComponent(employeeId)}/details`);
      setDetails(res.data);
    } catch (e) {
      console.error(e);
      setDetails(null);
    } finally {
      setDetailsLoading(false);
    }
  }, []);

  const refreshList = React.useCallback(async () => {
    const [s, r] = await Promise.all([
      apiFetch<{ data: Summary }>("/contractors/summary"),
      apiFetch<{ data: ContractorRow[] }>("/contractors"),
    ]);
    setSummary(s.data);
    setRows(r.data || []);
  }, []);

  function notifyDashboard() {
    // Keep the workforce KPIs/project headcount in sync immediately after a change.
    notifyDashboardDataChanged();
  }

  const filtered = React.useMemo(() => {
    let list = rows;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((r) => r.employeeName.toLowerCase().includes(q) || r.employeeId.toLowerCase().includes(q));
    }
    if (statusFilter !== "all") {
      list = list.filter((r) => r.contractStatus.toUpperCase() === statusFilter);
    }
    return list;
  }, [rows, search, statusFilter]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Contractors"
        description="Contractor lifecycle, reminders, extensions, and rehire management. Data sourced from Workforce/employee records."
        actions={
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={async () => {
              try {
                await apiFetch("/contractors/reconcile", { method: "POST" });
                const [s, r] = await Promise.all([
                  apiFetch<{ data: Summary }>("/contractors/summary"),
                  apiFetch<{ data: ContractorRow[] }>("/contractors"),
                ]);
                setSummary(s.data);
                setRows(r.data || []);
              } catch (e) { console.error(e); }
            }}>Reconcile reminders</Button>
            <Link href="/workforce"><Button variant="outline" size="sm">Back to Workforce</Button></Link>
          </div>
        }
      />

      {summary && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <KpiCard icon={Users} label="Total Contractors" value={String(summary.totalContractors)} hint="All contractor records" />
          <KpiCard icon={UserCheck} label="Active Contractors" value={String(summary.activeContractors)} hint="Currently active" tone="success" />
          <KpiCard icon={UserX} label="Inactive Contractors" value={String(summary.inactiveContractors)} hint="Exited / inactive" />
          <KpiCard icon={Clock} label="Expiring ≤15 Days" value={String(summary.expiringIn15Days)} hint="Needs attention" tone="warning" />
          <KpiCard icon={AlertTriangle} label="Expiring ≤7 Days" value={String(summary.expiringIn7Days)} hint="High-risk window" tone="warning" />
          <KpiCard icon={BadgeCheck} label="Awaiting Decision" value={String(summary.awaitingExtensionDecision)} hint="Extension pending" />
          <KpiCard icon={BadgeCheck} label="Extended" value={String(summary.extendedContractors)} hint="Extended contracts" tone="info" />
          <KpiCard icon={Copy} label="Duplicate Assignments" value={String(summary.duplicateProjectAssignments)} hint="Overlapping projects" />
          <KpiCard icon={ThumbsUp} label="Rehire Eligible" value={String(summary.eligibleForRehire)} hint="Marked eligible" tone="success" />
          <KpiCard icon={ThumbsDown} label="Not Eligible" value={String(summary.notEligibleForRehire)} hint="Marked not eligible" />
        </div>
      )}

      <Panel className="p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <input
            className="h-9 w-full max-w-xs rounded-md border border-input bg-transparent px-3 text-sm"
            placeholder="Search by name or ID…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="EXPIRING_SOON">Expiring Soon</option>
            <option value="HIGH">High</option>
            <option value="EXTENDED">Extended</option>
            <option value="EXPIRED">Expired</option>
            <option value="INACTIVE">Inactive</option>
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-xs">
            <thead>
              <tr className="border-b border-border/60 text-left text-[10px] uppercase tracking-wide text-muted-foreground">
                <th className="py-2 pr-2">Employee</th>
                <th className="py-2 pr-2">Designation</th>
                <th className="py-2 pr-2">Project</th>
                <th className="py-2 pr-2">PM</th>
                <th className="py-2 pr-2">Start</th>
                <th className="py-2 pr-2">End</th>
                <th className="py-2 pr-2">Days Left</th>
                <th className="py-2 pr-2">Status</th>
                <th className="py-2 pr-2">Extension</th>
                <th className="py-2 pr-2">Rehire</th>
                <th className="py-2 pr-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={11} className="py-6 text-center text-muted-foreground">Loading…</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={11} className="py-6 text-center text-muted-foreground">No contractors found.</td></tr>
              ) : (
                filtered.map((r) => (
                  <tr key={r.employeeId} className="border-b border-border/40">
                    <td className="py-2 pr-2">
                      <div className="font-medium">{r.employeeName}</div>
                      <div className="text-[10px] text-muted-foreground">{r.employeeId}</div>
                    </td>
                    <td className="py-2 pr-2">{r.designation || "—"}</td>
                    <td className="py-2 pr-2">{r.currentProject}</td>
                    <td className="py-2 pr-2">{r.projectManager || "—"}</td>
                    <td className="py-2 pr-2">{r.contractStartDate}</td>
                    <td className="py-2 pr-2">{r.contractEndDate}</td>
                    <td className="py-2 pr-2">{r.daysRemaining}</td>
                    <td className="py-2 pr-2">{statusBadge(r.contractStatus)}</td>
                    <td className="py-2 pr-2 text-[10px]">{r.extensionStatus}</td>
                    <td className="py-2 pr-2 text-[10px]">{r.rehireEligibility}</td>
                    <td className="py-2 pr-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => { setSelected(r.employeeId); void loadDetails(r.employeeId); }}
                      >
                        View
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Panel>

      {selected && (
        <Panel className="p-4">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold">Contractor details: {selected}</h3>
            <Button size="sm" variant="ghost" onClick={() => { setSelected(null); setDetails(null); }}>Close</Button>
          </div>
          {detailsLoading ? (
            <p className="text-sm text-muted-foreground">Loading details…</p>
          ) : details ? (
            <div className="space-y-4 text-sm">
              {details.contract && (details.contract.extensionStatus === "AWAITING_FIRST_DECISION" || details.contract.extensionStatus === "AWAITING_SECOND_DECISION") && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3 text-sm">
                  <p className="font-medium">Extension decision required</p>
                  <p className="mt-1 text-xs text-muted-foreground">Contract ends {details.contract.endDate}. Choose an action.</p>
                  <div className="mt-2 flex gap-2">
                    <Button size="sm" onClick={async () => {
                      try {
                        await apiFetch(`/contractors/${encodeURIComponent(details.employeeId)}/extend`, { method: "POST", body: JSON.stringify({}) });
                        await loadDetails(details.employeeId);
                      } catch (e) { console.error(e); alert("Failed to extend"); }
                    }}>Extend (15 days)</Button>
                    <Button size="sm" variant="outline" onClick={async () => {
                      try {
                        await apiFetch(`/contractors/${encodeURIComponent(details.employeeId)}/do-not-extend`, { method: "POST", body: JSON.stringify({}) });
                        await loadDetails(details.employeeId);
                      } catch (e) { console.error(e); alert("Failed"); }
                    }}>Do Not Extend</Button>
                  </div>
                </div>
              )}
              <div>
                <h4 className="mb-1 font-medium">Employee life cycle (last 5 projects)</h4>
                {details.lastFiveProjects.length === 0 ? (
                  <p className="text-muted-foreground">No project history available.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[600px] text-xs">
                      <thead>
                        <tr className="border-b text-left text-[10px] uppercase text-muted-foreground">
                          <th className="py-1 pr-2">Project</th>
                          <th className="py-1 pr-2">Client</th>
                          <th className="py-1 pr-2">PM</th>
                          <th className="py-1 pr-2">Start</th>
                          <th className="py-1 pr-2">End</th>
                          <th className="py-1 pr-2">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {details.lastFiveProjects.map((p, i) => (
                          <tr key={i} className="border-b border-border/40">
                            <td className="py-1 pr-2">{p.projectName}</td>
                            <td className="py-1 pr-2">{p.client || "—"}</td>
                            <td className="py-1 pr-2">{p.projectManager || "—"}</td>
                            <td className="py-1 pr-2">{p.startDate}</td>
                            <td className="py-1 pr-2">{p.endDate || "—"}</td>
                            <td className="py-1 pr-2">{p.assignmentStatus}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {details.employmentLifecycle !== "EXITED" && (
                <div className="rounded-lg border border-border/60 bg-muted/20 p-3 text-xs space-y-2">
                  <h4 className="font-medium text-sm">Close contract (mark inactive)</h4>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="space-y-1"><span className="text-muted-foreground">Last working date</span><input type="date" className="w-full rounded border px-2 py-1" value={closeForm.lastWorkingDate} onChange={e=>setCloseForm(f=>({...f,lastWorkingDate:e.target.value}))} /></label>
                    <label className="space-y-1"><span className="text-muted-foreground">Closure date</span><input type="date" className="w-full rounded border px-2 py-1" value={closeForm.contractClosureDate} onChange={e=>setCloseForm(f=>({...f,contractClosureDate:e.target.value}))} /></label>
                  </div>
                  <label className="block space-y-1"><span className="text-muted-foreground">Reason</span>
                    <select className="w-full rounded border px-2 py-1" value={closeForm.reasonCode} onChange={e=>setCloseForm(f=>({...f,reasonCode:e.target.value}))}>
                      <option value="PROJECT_COMPLETION">Project Completion</option>
                      <option value="CONTRACT_CLOSURE">Contract Closure</option>
                      <option value="ABSCONDING">Absconded</option>
                      <option value="PERSONAL_REASONS">Personal Reasons</option>
                      <option value="COMPENSATION">Compensation</option>
                      <option value="HIGHER_EDUCATION">Higher Education</option>
                      <option value="CAREER_GROWTH">Career Growth</option>
                      <option value="PERFORMANCE">Performance</option>
                      <option value="OTHER">Other</option>
                    </select>
                  </label>
                  {closeForm.reasonCode === "OTHER" && <label className="block space-y-1"><span className="text-muted-foreground">Other reason (required)</span><input className="w-full rounded border px-2 py-1" value={closeForm.reasonOtherComment} onChange={e=>setCloseForm(f=>({...f,reasonOtherComment:e.target.value}))} /></label>}
                  <div className="flex flex-wrap gap-4">
                    <label className="flex items-center gap-2"><input type="checkbox" checked={closeForm.reliableResource} onChange={e=>setCloseForm(f=>({...f,reliableResource:e.target.checked}))} /> Reliable resource</label>
                    <label className="flex items-center gap-2"><input type="checkbox" checked={closeForm.rehireEligible} onChange={e=>setCloseForm(f=>({...f,rehireEligible:e.target.checked}))} /> Rehire eligible</label>
                  </div>
                  <label className="block space-y-1"><span className="text-muted-foreground">Rehire recommendation</span><input className="w-full rounded border px-2 py-1" value={closeForm.rehireRecommendation} onChange={e=>setCloseForm(f=>({...f,rehireRecommendation:e.target.value}))} /></label>
                  <label className="block space-y-1"><span className="text-muted-foreground">Admin comments</span><textarea className="w-full rounded border px-2 py-1" rows={2} value={closeForm.adminComments} onChange={e=>setCloseForm(f=>({...f,adminComments:e.target.value}))} /></label>
                  <Button size="sm" onClick={async () => {
                    try {
                      await apiFetch(`/contractors/${encodeURIComponent(details.employeeId)}/close`, { method: "POST", body: JSON.stringify(closeForm) });
                      await Promise.all([loadDetails(details.employeeId), refreshList()]);
                      notifyDashboard();
                      alert("Contract closed / marked inactive.");
                    } catch (e) { console.error(e); alert("Failed to close contract. Check required fields."); }
                  }}>Submit & Mark Inactive</Button>
                </div>
              )}
              {(details.employmentLifecycle === "EXITED" || details.closure) && (
                <div className="rounded-lg border border-border/60 bg-muted/20 p-3">
                  <h4 className="mb-2 font-medium">Inactive / Rehire details</h4>
                  {details.closure ? (
                    <div className="grid gap-2 sm:grid-cols-2 text-xs">
                      <div><span className="text-muted-foreground">Last working date:</span> {details.closure.lastWorkingDate || "—"}</div>
                      <div><span className="text-muted-foreground">Closure date:</span> {details.closure.contractClosureDate || "—"}</div>
                      <div><span className="text-muted-foreground">Reason:</span> {details.closure.reasonCode || "—"} {details.closure.reasonOtherComment ? `(${details.closure.reasonOtherComment})` : ""}</div>
                      <div><span className="text-muted-foreground">Reliable resource:</span> {details.closure.reliableResource === true ? "Yes" : details.closure.reliableResource === false ? "No" : "—"}</div>
                      <div><span className="text-muted-foreground">Rehire eligible:</span> {details.closure.rehireEligible === true ? "Yes" : details.closure.rehireEligible === false ? "No" : "—"}</div>
                      <div className="sm:col-span-2"><span className="text-muted-foreground">Rehire recommendation:</span> {details.closure.rehireRecommendation || "—"}</div>
                      <div className="sm:col-span-2"><span className="text-muted-foreground">Admin comments:</span> {details.closure.adminComments || "—"}</div>
                    </div>
                  ) : (
                    <div className="grid gap-2 sm:grid-cols-2 text-xs">
                      <div><span className="text-muted-foreground">Rehire eligible (profile):</span> {details.contract?.rehireEligible === true ? "Yes" : details.contract?.rehireEligible === false ? "No" : "Not evaluated"}</div>
                      <div><span className="text-muted-foreground">Reliable (profile):</span> {details.contract?.rehireReliable === true ? "Yes" : details.contract?.rehireReliable === false ? "No" : "—"}</div>
                      <div className="sm:col-span-2"><span className="text-muted-foreground">Recommendation:</span> {details.contract?.rehireRecommendation || "—"}</div>
                      <div className="sm:col-span-2"><span className="text-muted-foreground">Comments:</span> {details.contract?.rehireComments || "—"}</div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Could not load details.</p>
          )}
        </Panel>
      )}
    </div>
  );
}
