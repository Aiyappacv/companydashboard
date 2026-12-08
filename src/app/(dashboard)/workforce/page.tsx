"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRightLeft,
  BadgeCheck,
  BriefcaseBusiness,
  Contact,
  Filter,
  Languages,
  SearchX,
  Timer,
  UserRoundCheck,
  Users,
  UserCheck,
  UserX,
  Download,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useDashboard } from "@/components/providers/dashboard-provider";
import { apiFetch } from "@/lib/api/client";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { PageHeader, Panel, SectionHeading } from "@/components/dashboard/page-header";
import { WorkforceDonut } from "@/components/charts/workforce-donut";
import { AvatarChip } from "@/components/dashboard/avatar";
import { MovementBadge } from "@/components/dashboard/status-badge";
import { ExportButton } from "@/components/dashboard/export-button";
import { EmployeeDrawer } from "@/components/dashboard/employee-drawer";
import { EmptyState } from "@/components/dashboard/states";
import { SearchInput } from "@/components/dashboard/table-tools";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { targetDesignationBreakdown } from "@/lib/calculations";
import { formatNumber, formatPercent } from "@/lib/utils/format";
import * as XLSX from "xlsx";
import { formatDate } from "@/lib/utils/date";
import { cn } from "@/lib/utils";
import type { Employee, EmploymentType, MovementType } from "@/types";

const MOVEMENT_TYPES: { value: MovementType | "all"; label: string }[] = [
  { value: "all", label: "All movements" },
  { value: "transfer", label: "Transfers" },
  { value: "promotion", label: "Promotions" },
  { value: "allocation_change", label: "Allocation changes" },
  { value: "onboarding", label: "Onboarding" },
  { value: "release", label: "Releases" },
];

interface EmploymentGroupStats {
  headcount: number;
  deployed: number;
  bench: number;
  averageAllocation: number;
  availableHours: number;
  ahtEfficiency: number;
}

function WorkforceGroupCard({
  title,
  description,
  icon: Icon,
  accent,
  stats,
  footer,
  onClick,
}: {
  title: string;
  description: string;
  icon: LucideIcon;
  accent: string;
  stats: { label: string; value: string; hint: string }[];
  footer: React.ReactNode;
  onClick?: () => void;
}) {
  return (
    <Panel
      className={cn("p-4", onClick && "cursor-pointer transition-colors hover:border-primary/30 hover:bg-card/80")}
      onClick={onClick}
      onKeyDown={onClick ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(); } } : undefined}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
    >
      <div className="flex items-start justify-between gap-3">
        <SectionHeading title={title} description={description} />
        <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg", accent)}>
          <Icon className="size-4" />
        </span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="rounded-xl border border-border/60 bg-muted/25 px-2.5 py-2"
          >
            <p className="text-[9px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
              {stat.label}
            </p>
            <p className="metric-numeral mt-1 text-base leading-none font-semibold">
              {stat.value}
            </p>
            <p className="mt-1 text-[9px] text-muted-foreground">{stat.hint}</p>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-border/60 bg-muted/20 px-2.5 py-2 text-[10px] text-muted-foreground">
        {footer}
      </div>
    </Panel>
  );
}

type StatusFilter = "active" | "inactive";

export default function WorkforcePage() {
  const { model, projectsById, resetFilters } = useDashboard();
  const [query, setQuery] = React.useState("");
  const [movementType, setMovementType] = React.useState<MovementType | "all">("all");
  const [selectedEmployee, setSelectedEmployee] = React.useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [selectedEmploymentGroup, setSelectedEmploymentGroup] = React.useState<EmploymentType | null>(null);
  const [pivotData, setPivotData] = React.useState<{ sheet?: string; headers?: string[]; rows?: Record<string, unknown>[] } | null>(null);
  const [lobSearch, setLobSearch] = React.useState("");
  const [lobSort, setLobSort] = React.useState<{ key: "lob" | "start" | "end" | "count"; dir: "asc" | "desc" }>({ key: "count", dir: "desc" });

  // Status panel state
  const [statusPanelOpen, setStatusPanelOpen] = React.useState(false);
  const [statusPanelMode, setStatusPanelMode] = React.useState<StatusFilter>("active");
  const [statusEmployees, setStatusEmployees] = React.useState<Employee[]>([]);
  const [statusLoading, setStatusLoading] = React.useState(false);
  const [statusSearch, setStatusSearch] = React.useState("");
  const [statusDesignation, setStatusDesignation] = React.useState<string>("all");
  const [statusEmploymentType, setStatusEmploymentType] = React.useState<string>("all");
  const [statusProjectId, setStatusProjectId] = React.useState<string>("all");
  const [statusSort, setStatusSort] = React.useState<string>("name_asc");
  const [statusPage, setStatusPage] = React.useState(1);
  const STATUS_PAGE_SIZE = 25;

  React.useEffect(() => {
    let mounted = true;
    apiFetch<{ data: { sheet?: string; headers?: string[]; rows?: Record<string, unknown>[] } }>("/imports/employees/pivot")
      .then((res) => { if (mounted) setPivotData(res.data); })
      .catch(() => { /* workbook may be unavailable in deployed env */ });
    return () => { mounted = false; };
  }, []);

  const summary = model.summary;
  const distinctLanguages = React.useMemo(() => new Set(model.employees.flatMap((e) => e.skills || [])).size, [model.employees]);
  const designationBreakdown = React.useMemo(() => targetDesignationBreakdown(model.employees), [model.employees]);
  const lobRows = React.useMemo(() => {
    const map = new Map<string, { lob: string; count: number }>();
    for (const e of model.employees) {
      const name = (e.lob || "").trim() || "Unassigned";
      const cur = map.get(name) || { lob: name, count: 0 };
      cur.count += 1;
      map.set(name, cur);
    }
    let rows = Array.from(map.values()).map((r) => ({ lob: r.lob, startDate: null as string | null, endDate: null as string | null, count: r.count }));
    if (lobSearch.trim()) {
      const q = lobSearch.trim().toLowerCase();
      rows = rows.filter((r) => r.lob.toLowerCase().includes(q));
    }
    rows.sort((a, b) => {
      const dir = lobSort.dir === "asc" ? 1 : -1;
      if (lobSort.key === "lob") return a.lob.localeCompare(b.lob) * dir;
      if (lobSort.key === "count") return (a.count - b.count) * dir;
      // start/end not available
      return 0;
    });
    return rows;
  }, [model.employees, lobSearch, lobSort]);
  const lobTotal = React.useMemo(() => lobRows.reduce((s, r) => s + r.count, 0), [lobRows]);
  const employeesById = React.useMemo(
    () => new Map(model.allEmployees.map((employee) => [employee.id, employee])),
    [model.allEmployees],
  );

  const openStatusPanel = React.useCallback(async (mode: StatusFilter) => {
    setStatusPanelMode(mode);
    setStatusPanelOpen(true);
    setStatusPage(1);
    setStatusSearch("");
    setStatusDesignation("all");
    setStatusEmploymentType("all");
    setStatusProjectId("all");
    setStatusSort("name_asc");
    setStatusLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("status", mode);
      const res = await apiFetch<{ data: Employee[] }>(`/workforce/employees-by-status?${params.toString()}`);
      setStatusEmployees(res.data || []);
    } catch {
      setStatusEmployees([]);
    } finally {
      setStatusLoading(false);
    }
  }, []);

  const employmentGroups = React.useMemo(() => {
    const build = (type: EmploymentType): EmploymentGroupStats => {
      const people = model.employees.filter(
        (employee) => employee.employmentType === type,
      );
      const production = people.filter((employee) => employee.actualAHT > 0);
      const expectedAHT = production.reduce(
        (acc, employee) => acc + employee.expectedAHT,
        0,
      );
      const actualAHT = production.reduce(
        (acc, employee) => acc + employee.actualAHT,
        0,
      );

      return {
        headcount: people.length,
        deployed: people.filter((employee) => employee.allocationPercent > 0).length,
        bench: people.filter((employee) => employee.allocationPercent === 0).length,
        averageAllocation: people.length
          ? people.reduce((acc, employee) => acc + employee.allocationPercent, 0) /
            people.length /
            100
          : 0,
        availableHours: people.reduce(
          (acc, employee) => acc + employee.availableCapacityHours,
          0,
        ),
        ahtEfficiency: actualAHT > 0 ? expectedAHT / actualAHT : 1,
      };
    };

    return {
      permanent: build("FTE"),
      freelance: build("Contract"),
      other: build("Other"),
    };
  }, [model.employees]);

  const movements = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return [...model.movements]
      .filter((movement) => {
        if (movementType !== "all" && movement.type !== movementType) return false;
        if (!needle) return true;
        const employee = employeesById.get(movement.employeeId);
        const from = movement.previousProjectId
          ? projectsById.get(movement.previousProjectId)?.name ?? ""
          : "bench";
        const to = movement.newProjectId
          ? projectsById.get(movement.newProjectId)?.name ?? ""
          : "bench";
        return `${employee?.name ?? ""} ${movement.reason} ${from} ${to} ${movement.approvedBy}`
          .toLowerCase()
          .includes(needle);
      })
      .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate));
  }, [model.movements, movementType, query, employeesById, projectsById]);

  const available = model.employees.filter(
    (employee) => employee.allocationPercent === 0,
  );
  const totalAvailableHours = available.reduce(
    (acc, employee) => acc + employee.availableCapacityHours,
    0,
  );
  const hasAllocationData = model.assignments.length > 0;


  const exportRows = model.employees.map((employee) => {
    const project = employee.currentProjectId
      ? projectsById.get(employee.currentProjectId)
      : null;
    return {
      employee_id: employee.id,
      name: employee.name,
      email: employee.email,
      designation: employee.designation,
      employment_type: employee.employmentType,
      status: employee.status,
      project: project?.name ?? "Bench",
      manager: employeesById.get(employee.managerId)?.name ?? "",
      allocation: employee.allocationPercent,
      location: employee.location,
      actual_aht: employee.actualAHT,
      expected_aht: employee.expectedAHT,
      skills: employee.skills.join("; "),
    };
  });

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="People & capacity"
        title="Workforce"
        description="Headcount, employment mix, designation capacity and every movement in the filtered programme. Click any person to open their profile and deployment history."
        actions={
          <>
            <Link
              href="/employees"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium hover:bg-muted"
            >
              <Contact className="size-3.5" /> Directory
            </Link>
            <Link
              href="/employees"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium hover:bg-muted"
            >
              Import
            </Link>
            <ExportButton
              filename="fallkm-workforce.xlsx"
              rows={exportRows}
              label="Export workforce"
            />
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-border/60 bg-card/55 px-3.5 py-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5">
            <span className="status-dot bg-success" />
            <span className="font-semibold">{summary.availableHeadcount}</span>
            <span className="text-muted-foreground">available for deployment</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="status-dot bg-warning" />
            <span className="font-semibold">{model.movements.length}</span>
            <span className="text-muted-foreground">movements in scope</span>
          </span>
          <span className="hidden items-center gap-1.5 text-muted-foreground sm:inline-flex">
            <Timer className="size-3" /> {formatNumber(totalAvailableHours)}h available this week
          </span>
          <button
            type="button"
            onClick={resetFilters}
            className="ml-auto text-[10.5px] font-semibold text-primary hover:underline"
          >
            Reset scope
          </button>
        </div>
      </PageHeader>

      <section aria-label="Workforce indicators" className="grid grid-cols-2 gap-2.5 md:grid-cols-4 xl:grid-cols-8">
        <KpiCard
          label="Total workforce"
          value={formatNumber(summary.totalWorkforce)}
          hint={`${model.projects.length} projects in scope`}
          icon={Users}
          href="/employees"
          tone="primary"
          meta={<span className="text-[9.5px] text-muted-foreground">people</span>}
        />
        <KpiCard
          label="FTE headcount"
          value={formatNumber(summary.fteHeadcount)}
          hint={`${formatPercent(summary.fteHeadcount / Math.max(1, summary.totalWorkforce), 0)} of workforce`}
          icon={BadgeCheck}
          href="/capacity"
          tone="success"
          meta={<span className="text-[9.5px] text-muted-foreground">core</span>}
        />
        <KpiCard
          label="Contract"
          value={formatNumber(summary.contractHeadcount)}
          hint={`${model.assumptions.contractFteFactor} FTE weighting`}
          icon={BriefcaseBusiness}
          href="/capacity"
          tone="warning"
          meta={<span className="text-[9.5px] text-muted-foreground">flex</span>}
        />
        <KpiCard
          label="Other"
          value={formatNumber(summary.otherHeadcount ?? 0)}
          hint="Ongoing / Internship - not in FTE or Contract totals"
          icon={Users}
          href="/employees"
          tone="info"
          meta={<span className="text-[9.5px] text-muted-foreground">separate</span>}
        />
        <KpiCard
          label="On bench"
          value={hasAllocationData ? formatNumber(summary.availableHeadcount) : "N/A"}
          hint={hasAllocationData ? `${formatNumber(totalAvailableHours)}h unallocated` : "Allocation data unavailable"}
          icon={UserRoundCheck}
          href="/capacity"
          tone="info"
          meta={<span className="text-[9.5px] text-muted-foreground">{hasAllocationData ? "redeployable" : "no data"}</span>}
        />
        <KpiCard
          label="Active Employees"
          value={formatNumber(summary.activeEmployees ?? 0)}
          hint={`${formatPercent((summary.activeEmployees ?? 0) / Math.max(1, summary.totalWorkforce), 0)} of workforce`}
          icon={UserCheck}
          tone="success"
          meta={<span className="text-[9.5px] font-semibold text-success">Active</span>}
          onClick={() => void openStatusPanel("active")}
          action={<span className="text-[9px] text-muted-foreground">Click to view</span>}
        />
        <KpiCard
          label="Inactive Employees"
          value={formatNumber(summary.inactiveEmployees ?? 0)}
          hint={`${formatPercent((summary.inactiveEmployees ?? 0) / Math.max(1, summary.totalWorkforce), 0)} of workforce`}
          icon={UserX}
          tone="info"
          meta={<span className="text-[9.5px] font-semibold text-muted-foreground">Inactive</span>}
          onClick={() => void openStatusPanel("inactive")}
          action={<span className="text-[9px] text-muted-foreground">Click to view</span>}
        />
        <KpiCard
          label="Languages"
          value={formatNumber(distinctLanguages)}
          hint="Distinct skills/languages in filtered workforce"
          icon={Languages}
          tone="neutral"
          meta={<span className="text-[9.5px] text-muted-foreground">skills</span>}
        />
      </section>

      <div className="grid gap-3 xl:grid-cols-12">
        <Panel className="p-4 xl:col-span-4">
          <SectionHeading
            title="Employment mix"
            description="FTE and contract composition for the current filter set."
            action={
              <Link href="/employees" className="text-[10.5px] font-semibold text-primary hover:underline">
                People
              </Link>
            }
          />
          <div className="mt-2">
            <WorkforceDonut summary={summary} />
          </div>
          <div className="mt-3 rounded-xl border border-border/60 bg-muted/25 p-2.5">
            <p className="text-[9px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
              Contract weighting
            </p>
            <p className="mt-1 text-[10.5px] leading-relaxed text-muted-foreground">
              Contract headcount is weighted at{" "}
              <span className="font-semibold text-foreground">
                {model.assumptions.contractFteFactor} FTE
              </span>{" "}
              for capacity calculations. {summary.contractHeadcount} contract colleagues contribute{" "}
              <span className="font-semibold text-foreground">
                {(summary.contractHeadcount * model.assumptions.contractFteFactor).toFixed(1)} FTE
              </span>
              .
            </p>
          </div>
        </Panel>

        <Panel className="overflow-hidden xl:col-span-8">
          <div className="px-4 pt-4 pb-3">
            <SectionHeading
              title="Designation mix"
              description="Headcount, allocation and AHT efficiency by role."
            />
          </div>
          <div className="border-t border-border/60 px-4 py-4">
            <div className="mb-3 flex items-center justify-between text-[10.5px] text-muted-foreground">
              <span>Total filtered workforce</span>
              <span className="font-semibold tabular-nums text-foreground">{designationBreakdown.total}</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {designationBreakdown.items.map((item) => {
                const palette =
                  item.designation === "Associate"
                    ? { bar: "bg-primary/60", badge: "bg-primary/10 text-primary" }
                    : item.designation === "SME"
                      ? { bar: "bg-success/60", badge: "bg-success/10 text-success" }
                      : item.designation === "Quality Analyst"
                        ? { bar: "bg-info/60", badge: "bg-info/10 text-info" }
                        : item.designation === "Team Lead"
                          ? { bar: "bg-warning/60", badge: "bg-warning/10 text-warning" }
                          : { bar: "bg-muted-foreground/50", badge: "bg-muted text-muted-foreground" };
                return (
                  <div
                    key={item.designation}
                    className="rounded-xl border border-border/60 bg-card/40 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold", palette.badge)}>
                        {item.designation}
                      </span>
                    </div>
                    <div className="mt-2 flex items-end justify-between gap-2">
                      <div className="text-[1.35rem] font-semibold leading-none tabular-nums text-foreground">
                        {item.headcount}
                      </div>
                      <div className="text-[10.5px] font-medium tabular-nums text-muted-foreground">
                        {formatPercent(item.percent, 0)}
                      </div>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className={cn("h-full rounded-full", palette.bar)}
                        style={{ width: `${Math.max(0, Math.min(100, item.percent * 100))}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="border-t border-border/60 px-4 py-4">
            <div className="mb-2">
              <p className="text-[11px] font-semibold tracking-[0.06em] text-foreground">LOB Headcount Overview</p>
              <p className="text-[10.5px] text-muted-foreground">Line of Business headcount from current filtered workforce (employee LOB field). LOB start/end dates are not available in the current data model.</p>
            </div>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <input
                className="h-8 w-full max-w-xs rounded-md border border-input bg-transparent px-2 text-xs"
                placeholder="Search LOB…"
                value={lobSearch}
                onChange={(e) => setLobSearch(e.target.value)}
              />
              <div className="ml-auto text-[10.5px] text-muted-foreground">Total HC: <span className="font-semibold text-foreground">{lobTotal}</span></div>
            </div>
            <div className="overflow-x-auto">
              {lobRows.length === 0 ? (
                <div className="px-2 py-4 text-center text-sm text-muted-foreground">No LOB records found for the current filters.</div>
              ) : (
                <table className="w-full min-w-[640px] text-xs">
                  <thead>
                    <tr className="border-y border-border/60 bg-muted/20 text-left text-[10px] uppercase tracking-wide text-muted-foreground">
                      <th className="px-3 py-2 cursor-pointer" onClick={() => setLobSort((s) => ({ key: "lob", dir: s.key === "lob" && s.dir === "asc" ? "desc" : "asc" }))}>LOB</th>
                      <th className="px-3 py-2">LOB Start Date</th>
                      <th className="px-3 py-2">LOB End Date</th>
                      <th className="px-3 py-2 text-right cursor-pointer" onClick={() => setLobSort((s) => ({ key: "count", dir: s.key === "count" && s.dir === "desc" ? "asc" : "desc" }))}>Current Head Count</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lobRows.map((r) => (
                      <tr key={r.lob} className="border-b border-border/40">
                        <td className="px-3 py-2">{r.lob}</td>
                        <td className="px-3 py-2 text-muted-foreground">—</td>
                        <td className="px-3 py-2 text-muted-foreground">—</td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums">{r.count}</td>
                      </tr>
                    ))}
                    <tr className="bg-muted/30 font-semibold">
                      <td className="px-3 py-2">Total</td>
                      <td className="px-3 py-2">—</td>
                      <td className="px-3 py-2">—</td>
                      <td className="px-3 py-2 text-right tabular-nums">{lobTotal}</td>
                    </tr>
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </Panel>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <WorkforceGroupCard
          title="Permanent employees"
          description={`${formatPercent(
            employmentGroups.permanent.headcount / Math.max(1, model.employees.length),
            0,
          )} of the filtered workforce on FTE terms.`}
          icon={BadgeCheck}
          accent="bg-success/12 text-success"
          onClick={() => setSelectedEmploymentGroup("FTE")}
          stats={[
            {
              label: "Headcount",
              value: formatNumber(employmentGroups.permanent.headcount),
              hint: "permanent / FTE",
            },
            {
              label: "Deployed",
              value: formatNumber(employmentGroups.permanent.deployed),
              hint: `${employmentGroups.permanent.bench} on bench`,
            },
            {
              label: "Available hours",
              value: `${formatNumber(employmentGroups.permanent.availableHours)}h`,
              hint: "unallocated capacity this week",
            },
          ]}
          footer={
            <>
              <span>
                <span className="font-semibold text-foreground">
                  {employmentGroups.permanent.bench}
                </span>{" "}
                on bench
              </span>
              <span aria-hidden>·</span>
              <span>
                <span className="font-semibold text-foreground">
                  {formatNumber(employmentGroups.permanent.availableHours)}h
                </span>{" "}
                available this week
              </span>
            </>
          }
        />
        <WorkforceGroupCard
          title="Freelancers"
          description={`${formatPercent(
            employmentGroups.freelance.headcount / Math.max(1, model.employees.length),
            0,
          )} of the filtered workforce on contract terms, weighted at ${model.assumptions.contractFteFactor} FTE.`}
          icon={BriefcaseBusiness}
          accent="bg-warning/16 text-warning"
          onClick={() => setSelectedEmploymentGroup("Contract")}
          stats={[
            {
              label: "Headcount",
              value: formatNumber(employmentGroups.freelance.headcount),
              hint: "freelance / contract",
            },
            {
              label: "FTE equivalent",
              value: (
                employmentGroups.freelance.headcount * model.assumptions.contractFteFactor
              ).toFixed(1),
              hint: `${model.assumptions.contractFteFactor} weighting`,
            },
            {
              label: "Deployed",
              value: formatNumber(employmentGroups.freelance.deployed),
              hint: `${employmentGroups.freelance.bench} on bench`,
            },
            {
              label: "Available hours",
              value: `${formatNumber(employmentGroups.freelance.availableHours)}h`,
              hint: "unallocated capacity this week",
            },
          ]}
          footer={
            <>
              <span>
                <span className="font-semibold text-foreground">
                  {employmentGroups.freelance.bench}
                </span>{" "}
                on bench
              </span>
              <span aria-hidden>·</span>
              <span>
                <span className="font-semibold text-foreground">
                  {formatNumber(employmentGroups.freelance.availableHours)}h
                </span>{" "}
                available this week
              </span>
            </>
          }
        />
        <WorkforceGroupCard
          title="Other workforce"
          description={`${formatPercent(
            employmentGroups.other.headcount / Math.max(1, model.employees.length),
            0,
          )} of the filtered workforce in Other categories (Ongoing/Internship). Kept separate from FTE and Contract totals.`}
          icon={Users}
          accent="bg-info/12 text-info"
          onClick={() => setSelectedEmploymentGroup("Other")}
          stats={[
            {
              label: "Headcount",
              value: formatNumber(employmentGroups.other.headcount),
              hint: "ongoing / internship",
            },
            {
              label: "Deployed",
              value: formatNumber(employmentGroups.other.deployed),
              hint: `${employmentGroups.other.bench} on bench`,
            },
            {
              label: "Available hours",
              value: `${formatNumber(employmentGroups.other.availableHours)}h`,
              hint: "unallocated capacity this week",
            },
          ]}
          footer={
            <>
              <span>
                <span className="font-semibold text-foreground">
                  {employmentGroups.other.bench}
                </span>{" "}
                on bench
              </span>
              <span aria-hidden>·</span>
              <span>Not included in FTE/Contract totals</span>
            </>
          }
        />
      </div>

      <Panel className="overflow-hidden">
        <div className="px-4 pt-4 pb-3">
          <SectionHeading
            title="Designation mix"
            description="Headcount, allocation and AHT efficiency by role."
          />
        </div>
        <div className="border-t border-border/60 px-4 py-4">
          <div className="mb-3 flex items-center justify-between text-[10.5px] text-muted-foreground">
            <span>Total filtered workforce</span>
            <span className="font-semibold tabular-nums text-foreground">{designationBreakdown.total}</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {designationBreakdown.items.map((item) => {
              const palette =
                item.designation === "Associate"
                  ? { bar: "bg-primary/60", badge: "bg-primary/10 text-primary" }
                  : item.designation === "SME"
                    ? { bar: "bg-success/60", badge: "bg-success/10 text-success" }
                    : item.designation === "Quality Analyst"
                      ? { bar: "bg-info/60", badge: "bg-info/10 text-info" }
                      : item.designation === "Team Lead"
                        ? { bar: "bg-warning/60", badge: "bg-warning/10 text-warning" }
                        : { bar: "bg-muted-foreground/50", badge: "bg-muted text-muted-foreground" };
              return (
                <div
                  key={item.designation}
                  className="rounded-xl border border-border/60 bg-card/40 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold", palette.badge)}>
                      {item.designation}
                    </span>
                  </div>
                  <div className="mt-2 flex items-end justify-between gap-2">
                    <div className="text-[1.35rem] font-semibold leading-none tabular-nums text-foreground">
                      {item.headcount}
                    </div>
                    <div className="text-[10.5px] font-medium tabular-nums text-muted-foreground">
                      {formatPercent(item.percent, 0)}
                    </div>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className={cn("h-full rounded-full", palette.bar)}
                      style={{ width: `${Math.max(0, Math.min(100, item.percent * 100))}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </Panel>

      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border/60 px-4 pt-4 pb-3">
          <SectionHeading
            title="Movement timeline"
            description="Transfers, promotions, allocation changes and releases in the current scope."
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder="Search people, projects or reasons…"
              label="Search movements"
            />
            <Select
              value={movementType}
              onValueChange={(value) =>
                setMovementType((value as MovementType | null) ?? "all")
              }
            >
              <SelectTrigger size="sm" aria-label="Filter movement type" className="bg-card/60">
                <Filter className="size-3 text-muted-foreground" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                {MOVEMENT_TYPES.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <ExportButton
              filename="fallkm-movements.xlsx"
              label="Export"
              size="sm"
              rows={movements.map((movement) => ({
                employee: employeesById.get(movement.employeeId)?.name ?? movement.employeeId,
                type: movement.type,
                from: movement.previousProjectId
                  ? projectsById.get(movement.previousProjectId)?.name ?? "Bench"
                  : "Bench",
                to: movement.newProjectId
                  ? projectsById.get(movement.newProjectId)?.name ?? "Bench"
                  : "Bench",
                effective_date: movement.effectiveDate,
                allocation_before: movement.allocationBefore,
                allocation_after: movement.allocationAfter,
                reason: movement.reason,
                approved_by: movement.approvedBy,
              }))}
            />
          </div>
        </div>

        {movements.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={SearchX}
              title="No movements match this view"
              description="Try another movement type, clear the search, or widen the top-bar filters to include more projects."
            />
          </div>
        ) : (
          <ol className="relative mx-4 border-l border-border/70 py-2 pl-4">
            {movements.slice(0, 18).map((movement) => {
              const employee = employeesById.get(movement.employeeId);
              const from = movement.previousProjectId
                ? projectsById.get(movement.previousProjectId)
                : null;
              const to = movement.newProjectId
                ? projectsById.get(movement.newProjectId)
                : null;
              return (
                <li key={movement.id} className="relative pb-3 last:pb-1">
                  <span
                    aria-hidden
                    className="absolute top-3 -left-[21px] size-2.5 rounded-full border-2 border-card bg-primary"
                  />
                  <div className="rounded-xl border border-border/60 bg-card/45 p-2.5 transition-colors hover:border-primary/25 hover:bg-card">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedEmployee(movement.employeeId);
                          setDrawerOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 rounded focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        {employee ? (
                          <AvatarChip name={employee.name} tint="#d6ddf6" size="xs" />
                        ) : null}
                        <span className="text-[11px] font-semibold hover:text-primary">
                          {employee?.name ?? movement.employeeId}
                        </span>
                      </button>
                      <MovementBadge type={movement.type} />
                      <span className="text-[10px] text-muted-foreground">
                        {from?.code ?? "Bench"} → {to?.code ?? "Bench"}
                      </span>
                      <span className="ml-auto text-[9.5px] text-muted-foreground">
                        {formatDate(movement.effectiveDate)}
                      </span>
                    </div>
                    <p className="mt-1 text-[10.5px] text-foreground/85">{movement.reason}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9px] text-muted-foreground">
                      <span>
                        {movement.previousDesignation} → {movement.newDesignation}
                      </span>
                      <span>·</span>
                      <span>
                        {movement.allocationBefore}% → {movement.allocationAfter}% allocation
                      </span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1">
                        <ArrowRightLeft className="size-2.5" /> approved by {movement.approvedBy}
                      </span>
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {movements.length > 18 ? (
          <div className="border-t border-border/60 px-4 py-2.5 text-[10px] text-muted-foreground">
            Showing the 18 most recent of {movements.length} movements. Export the CSV for the full
            history.
          </div>
        ) : null}
      </Panel>

      <Panel className="overflow-hidden">
        <div className="px-4 pt-4 pb-3">
          <SectionHeading
            title="Pivot_Raw_data"
            description="Source pivot sheet from the headcount workbook, shown for reference."
          />
        </div>
        {pivotData ? (
          <div className="overflow-x-auto border-t border-border/60">
            <table className="w-full min-w-[720px] text-xs">
              <thead>
                <tr className="bg-muted/20">
                  {(pivotData.headers || []).map((h, i) => (
                    <th key={`${h}-${i}`} className="px-3 py-2 text-left text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                      {h || `Column ${i + 1}`}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {((pivotData.rows as Record<string, unknown>[] | undefined) || []).map((row, idx) => (
                  <tr key={idx} className="border-t border-border/40">
                    {((pivotData.headers as string[] | undefined) || []).map((h, i) => (
                      <td key={`${h}-${i}`} className="px-3 py-2 text-[10.5px] text-muted-foreground">
                        {String(row?.[h] ?? "—")}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="border-t border-border/60 px-4 py-6 text-[11px] text-muted-foreground">
            Pivot_Raw_data is unavailable in this environment.
          </div>
        )}
      </Panel>

      <Dialog open={!!selectedEmploymentGroup} onOpenChange={(o) => { if (!o) setSelectedEmploymentGroup(null); }}>
        <DialogContent className="max-w-[96vw] sm:max-w-[96vw] w-[96vw] h-[90vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>
              {selectedEmploymentGroup === "FTE" ? "Permanent Employees (FTE)" : selectedEmploymentGroup === "Contract" ? "Freelancers (Contract)" : selectedEmploymentGroup === "Other" ? "Other Workforce (Ongoing/Internship)" : "Employees"}
            </DialogTitle>
          </DialogHeader>
          <div className="flex-1 min-h-0 overflow-auto rounded border border-border/60">
            <table className="w-full min-w-[900px] text-xs">
              <thead>
                <tr className="bg-muted/20">
                  {["Name","EMP ID","Official ID","Role","Manager","LOB","Location","Status","Notice","Needs review"].map((h) => (
                    <th key={h} className="px-3 py-2 text-left text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {model.employees
                  .filter((e) => e.employmentType === selectedEmploymentGroup)
                  .map((e) => (
                    <tr key={e.id} className="cursor-pointer border-t border-border/40 hover:bg-muted/20" onClick={() => { setSelectedEmployee(e.id); setDrawerOpen(true); }}>
                      <td className="px-3 py-2 font-medium text-foreground">{e.name}</td>
                      <td className="px-3 py-2 text-muted-foreground">{e.sourceEmployeeId ?? "—"}</td>
                      <td className="px-3 py-2 text-muted-foreground">{e.officialEmail ?? e.email}</td>
                      <td className="px-3 py-2 text-muted-foreground">{e.employmentCategory ?? e.employmentType}</td>
                      <td className="px-3 py-2 text-muted-foreground">{e.managerName ?? "—"}</td>
                      <td className="px-3 py-2 text-muted-foreground">{e.lob ?? "—"}</td>
                      <td className="px-3 py-2 text-muted-foreground">{e.location ?? "—"}</td>
                      <td className="px-3 py-2 text-muted-foreground">{e.sourceStatus ?? "—"}</td>
                      <td className="px-3 py-2 text-muted-foreground">{e.noticeStatus ?? "—"}</td>
                      <td className="px-3 py-2 text-muted-foreground">{e.needsReview ? "Yes" : "No"}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </DialogContent>
      </Dialog>

      {/* Active/Inactive Employees Panel */}
      <Dialog open={statusPanelOpen} onOpenChange={setStatusPanelOpen}>
        <DialogContent className="max-w-[96vw] sm:max-w-[96vw] w-[96vw] h-[90vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>{statusPanelMode === "active" ? "Active Employees" : "Inactive Employees"}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-wrap items-center gap-2 pb-3">
            <SearchInput value={statusSearch} onChange={setStatusSearch} placeholder="Search name, ID, email" label="Search employees" />
            <Select value={statusDesignation} onValueChange={(v) => setStatusDesignation(v ?? "all")}>
              <SelectTrigger className="h-8 w-44 text-xs"><SelectValue placeholder="Designation" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All designations</SelectItem>
                {Array.from(new Set(statusEmployees.map((e) => e.designation).filter(Boolean))).sort().map((d) => (
                  <SelectItem key={d} value={d}>{d}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={statusEmploymentType} onValueChange={(v) => setStatusEmploymentType(v ?? "all")}>
              <SelectTrigger className="h-8 w-40 text-xs"><SelectValue placeholder="Employment" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All types</SelectItem>
                <SelectItem value="FTE">FTE</SelectItem>
                <SelectItem value="Contract">Contract</SelectItem>
                <SelectItem value="Other">Other</SelectItem>
              </SelectContent>
            </Select>
            <Select value={statusProjectId} onValueChange={(v) => setStatusProjectId(v ?? "all")}>
              <SelectTrigger className="h-8 w-48 text-xs"><SelectValue placeholder="Project/Client" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All projects</SelectItem>
                {model.projects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={statusSort} onValueChange={(v) => setStatusSort(v ?? "name_asc")}>
              <SelectTrigger className="h-8 w-44 text-xs"><SelectValue placeholder="Sort" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="name_asc">Name A–Z</SelectItem>
                <SelectItem value="name_desc">Name Z–A</SelectItem>
                <SelectItem value="designation_asc">Designation A–Z</SelectItem>
                <SelectItem value="designation_desc">Designation Z–A</SelectItem>
                <SelectItem value="joinedOn_asc">Joined oldest</SelectItem>
                <SelectItem value="joinedOn_desc">Joined newest</SelectItem>
              </SelectContent>
            </Select>
            <button
              type="button"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium hover:bg-muted"
              onClick={() => {
                const q = statusSearch.trim().toLowerCase();
                const rows = statusEmployees.filter((e) => {
                  if (statusDesignation !== "all" && (e.designation || "") !== statusDesignation) return false;
                  if (statusEmploymentType !== "all" && (e.employmentType || "") !== statusEmploymentType) return false;
                  if (statusProjectId !== "all" && (e.currentProjectId || "") !== statusProjectId) return false;
                  if (q && !(String(e.name||"").toLowerCase().includes(q) || String(e.email||"").toLowerCase().includes(q) || String(e.id||"").toLowerCase().includes(q) || String(e.officialEmail||"").toLowerCase().includes(q))) return false;
                  return true;
                });
                const sorted = [...rows];
                if (statusSort === "name_desc") sorted.sort((a,b)=>String(b.name||"").localeCompare(String(a.name||"")));
                else if (statusSort === "designation_asc") sorted.sort((a,b)=>String(a.designation||"").localeCompare(String(b.designation||"")));
                else if (statusSort === "designation_desc") sorted.sort((a,b)=>String(b.designation||"").localeCompare(String(a.designation||"")));
                else if (statusSort === "joinedOn_asc") sorted.sort((a,b)=>String(a.joinedOn||"").localeCompare(String(b.joinedOn||"")));
                else if (statusSort === "joinedOn_desc") sorted.sort((a,b)=>String(b.joinedOn||"").localeCompare(String(a.joinedOn||"")));
                else sorted.sort((a,b)=>String(a.name||"").localeCompare(String(b.name||"")));
                const exportRows = sorted.map((e) => ({
                  "Employee ID": e.id,
                  "Employee Name": e.name,
                  "Email": e.officialEmail || e.email || "",
                  "Designation": e.designation || "",
                  "Employment Type": e.employmentType || "",
                  "Project/Client": e.currentProjectId ? (projectsById.get(e.currentProjectId)?.name ?? e.currentProjectId) : "Bench",
                  "Department/LOB": e.lob || "",
                  "Date of Joining": e.joinedOn || "",
                  "Date of Exit": e.thirdLwd || e.secondLwd || e.firstLwd || "",
                  "Status": statusPanelMode === "active" ? "Active" : "Inactive",
                  "Reporting Manager": e.managerName || e.managerId || "",
                  "Location": e.location || "",
                }));
                const ws = XLSX.utils.json_to_sheet(exportRows);
                const wb = XLSX.utils.book_new();
                XLSX.utils.book_append_sheet(wb, ws, "Employees");
                XLSX.writeFile(wb, `fallkm-${statusPanelMode}-employees.xlsx`);
              }}
            >
              <Download className="size-3.5" /> Export Excel
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-auto rounded border border-border/60">
            {statusLoading ? (
              <div className="p-6 text-center text-[11px] text-muted-foreground">Loading…</div>
            ) : (
              <table className="w-full min-w-[1200px] text-xs">
                <thead>
                  <tr className="bg-muted/20">
                    {["Employee ID","Employee Name","Email","Designation","Employment Type","Project/Client","Department/LOB","Date of Joining","Date of Exit","Status","Reporting Manager","Location"].map((h) => (
                      <th key={h} className="px-3 py-2 text-left text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const q = statusSearch.trim().toLowerCase();
                    const rows = statusEmployees.filter((e) => {
                      if (statusDesignation !== "all" && (e.designation || "") !== statusDesignation) return false;
                      if (statusEmploymentType !== "all" && (e.employmentType || "") !== statusEmploymentType) return false;
                      if (statusProjectId !== "all" && (e.currentProjectId || "") !== statusProjectId) return false;
                      if (q && !(String(e.name||"").toLowerCase().includes(q) || String(e.email||"").toLowerCase().includes(q) || String(e.id||"").toLowerCase().includes(q) || String(e.officialEmail||"").toLowerCase().includes(q))) return false;
                      return true;
                    });
                    const sorted = [...rows];
                    if (statusSort === "name_desc") sorted.sort((a,b)=>String(b.name||"").localeCompare(String(a.name||"")));
                    else if (statusSort === "designation_asc") sorted.sort((a,b)=>String(a.designation||"").localeCompare(String(b.designation||"")));
                    else if (statusSort === "designation_desc") sorted.sort((a,b)=>String(b.designation||"").localeCompare(String(a.designation||"")));
                    else if (statusSort === "joinedOn_asc") sorted.sort((a,b)=>String(a.joinedOn||"").localeCompare(String(b.joinedOn||"")));
                    else if (statusSort === "joinedOn_desc") sorted.sort((a,b)=>String(b.joinedOn||"").localeCompare(String(a.joinedOn||"")));
                    else sorted.sort((a,b)=>String(a.name||"").localeCompare(String(b.name||"")));
                    const pageRows = sorted.slice((statusPage-1)*STATUS_PAGE_SIZE, statusPage*STATUS_PAGE_SIZE);
                    if (pageRows.length === 0) {
                      return <tr><td colSpan={12} className="px-3 py-6 text-center text-muted-foreground">No employees found.</td></tr>;
                    }
                    return pageRows.map((e) => (
                      <tr key={e.id} className="cursor-pointer border-t border-border/40 hover:bg-muted/20" onClick={() => { setSelectedEmployee(e.id); setDrawerOpen(true); }}>
                        <td className="px-3 py-2 text-muted-foreground">{e.sourceEmployeeId ?? e.id ?? "—"}</td>
                        <td className="px-3 py-2 font-medium text-foreground">{e.name || "—"}</td>
                        <td className="px-3 py-2 text-muted-foreground">{e.officialEmail || e.email || "—"}</td>
                        <td className="px-3 py-2 text-muted-foreground">{e.designation || "—"}</td>
                        <td className="px-3 py-2 text-muted-foreground">{e.employmentType || "—"}</td>
                        <td className="px-3 py-2 text-muted-foreground">{e.currentProjectId ? (projectsById.get(e.currentProjectId)?.name ?? "—") : "Bench"}</td>
                        <td className="px-3 py-2 text-muted-foreground">{e.lob || "—"}</td>
                        <td className="px-3 py-2 text-muted-foreground">{e.joinedOn || "—"}</td>
                        <td className="px-3 py-2 text-muted-foreground">{e.thirdLwd || e.secondLwd || e.firstLwd || "—"}</td>
                        <td className="px-3 py-2">
                          <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold", statusPanelMode === "active" ? "bg-success/15 text-success" : "bg-muted text-muted-foreground")}>
                            {statusPanelMode === "active" ? "Active" : "Inactive"}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-muted-foreground">{e.managerName || "—"}</td>
                        <td className="px-3 py-2 text-muted-foreground">{e.location || "—"}</td>
                      </tr>
                    ));
                  })()}
                </tbody>
              </table>
            )}
          </div>
          <div className="flex items-center justify-between pt-2 text-[11px] text-muted-foreground">
            <span>Showing page {statusPage}</span>
            <div className="flex gap-2">
              <button type="button" className="rounded border border-border px-2 py-1 disabled:opacity-50" disabled={statusPage<=1} onClick={()=>setStatusPage(p=>Math.max(1,p-1))}>Prev</button>
              <button type="button" className="rounded border border-border px-2 py-1 disabled:opacity-50" onClick={()=>setStatusPage(p=>p+1)}>Next</button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <EmployeeDrawer
        employeeId={selectedEmployee}
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
      />
    </div>
  );
}
