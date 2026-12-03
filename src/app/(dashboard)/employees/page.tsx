"use client";

import * as React from "react";
import {
  BadgeCheck,
  Contact,
  Filter,
  SearchX,
  UserRoundCheck,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { useDashboard } from "@/components/providers/dashboard-provider";
import { useAuth } from "@/components/providers/auth-provider";
import { apiFetch } from "@/lib/api/client";
import { PageHeader, Panel } from "@/components/dashboard/page-header";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { AvatarChip } from "@/components/dashboard/avatar";
import { EmploymentBadge } from "@/components/dashboard/status-badge";
import { ProgressBar } from "@/components/dashboard/progress";
import { ExportButton } from "@/components/dashboard/export-button";
import { EmployeeDrawer } from "@/components/dashboard/employee-drawer";
import { EmptyState } from "@/components/dashboard/states";
import { Pagination, SearchInput, SortHeader, useTableState } from "@/components/dashboard/table-tools";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DESIGNATIONS } from "@/lib/services";
import { formatAHT, formatNumber, formatPercent } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import type { Designation, EmployeeStatus } from "@/types";

type SortColumn = "name" | "designation" | "allocation" | "aht" | "joined";

export default function EmployeeDirectoryPage() {
  const { model, projectsById, resetFilters, refresh } = useDashboard();
  const { hasPermission } = useAuth();
  const [query, setQuery] = React.useState("");
  const [designation, setDesignation] = React.useState<Designation | "all">("all");
  const [status, setStatus] = React.useState<EmployeeStatus | "all">("all");
  const [location, setLocation] = React.useState<string>("all");
  const [selected, setSelected] = React.useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [addOpen, setAddOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [form, setForm] = React.useState({ name: "", email: "", designation: "Analyst", employmentType: "FTE", location: "Bengaluru", managerId: "FKL-001", joinedOn: "2026-12-03", weeklyCapacityHours: 40, expectedAHT: 300, actualAHT: 300 });
  const table = useTableState<SortColumn>("name");

  const locations = React.useMemo(
    () => [...new Set(model.employees.map((employee) => employee.location))].sort(),
    [model.employees],
  );

  const filtered = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return model.employees.filter((employee) => {
      if (designation !== "all" && employee.designation !== designation) return false;
      if (status !== "all" && employee.status !== status) return false;
      if (location !== "all" && employee.location !== location) return false;
      if (!needle) return true;
      const manager = model.allEmployees.find((candidate) => candidate.id === employee.managerId);
      const project = employee.currentProjectId
        ? projectsById.get(employee.currentProjectId)
        : null;
      return `${employee.name} ${employee.email} ${employee.id} ${employee.designation} ${employee.location} ${manager?.name ?? ""} ${project?.name ?? ""} ${employee.skills.join(" ")}`
        .toLowerCase()
        .includes(needle);
    });
  }, [model.employees, model.allEmployees, designation, status, location, query, projectsById]);

  const sorted = React.useMemo(() => {
    const direction = table.sort.direction === "asc" ? 1 : -1;
    const value = (employee: (typeof filtered)[number]): string | number => {
      switch (table.sort.column) {
        case "name":
          return employee.name;
        case "designation":
          return employee.designation;
        case "allocation":
          return employee.allocationPercent;
        case "aht":
          return employee.actualAHT;
        case "joined":
          return employee.joinedOn;
      }
    };
    return [...filtered].sort((a, b) => {
      const left = value(a);
      const right = value(b);
      if (typeof left === "number" && typeof right === "number") {
        return (left - right) * direction;
      }
      return String(left).localeCompare(String(right)) * direction;
    });
  }, [filtered, table.sort]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / table.pageSize));
  const safePage = Math.min(table.page, pageCount);
  const pageRows = sorted.slice((safePage - 1) * table.pageSize, safePage * table.pageSize);

  const counts = React.useMemo(
    () => ({
      allocated: model.employees.filter((employee) => employee.allocationPercent > 0).length,
      available: model.employees.filter((employee) => employee.allocationPercent === 0).length,
      leave: model.employees.filter((employee) => employee.status === "On Leave").length,
      contractors: model.employees.filter((employee) => employee.employmentType === "Contract")
        .length,
    }),
    [model.employees],
  );

  const clearFilters = () => {
    setQuery("");
    setDesignation("all");
    setStatus("all");
    setLocation("all");
    table.resetPage();
  };

  const exportRows = sorted.map((employee) => ({
    employee_id: employee.id,
    name: employee.name,
    email: employee.email,
    designation: employee.designation,
    employment_type: employee.employmentType,
    status: employee.status,
    project: employee.currentProjectId
      ? projectsById.get(employee.currentProjectId)?.name ?? "—"
      : "Bench",
    manager: model.allEmployees.find((candidate) => candidate.id === employee.managerId)?.name ?? "",
    allocation: employee.allocationPercent,
    weekly_capacity_hours: employee.weeklyCapacityHours,
    available_hours: employee.availableCapacityHours,
    actual_aht: employee.actualAHT,
    expected_aht: employee.expectedAHT,
    location: employee.location,
    joined_on: employee.joinedOn,
    skills: employee.skills.join("; "),
  }));

  const hasLocalFilters =
    query !== "" || designation !== "all" || status !== "all" || location !== "all";

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={`Employee directory · ${formatNumber(model.allEmployees.length)} people`}
        title="Employee Directory"
        description="Every colleague in the filtered organisation with role, deployment, capacity and handle-time context. Open a profile for project history, manager line and movement timeline."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={resetFilters}>
              <Filter className="size-3.5" /> Reset scope
            </Button>
            <ExportButton
              filename="fallkm-employee-directory.csv"
              rows={exportRows}
              label="Export directory"
            />
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-border/70 bg-card px-2.5 py-1 text-[10.5px] text-muted-foreground">
            {formatNumber(model.summary.totalWorkforce)} people ·{" "}
            {formatNumber(model.summary.fteHeadcount)} FTE
          </span>
          <span className="rounded-full border border-border/70 bg-card px-2.5 py-1 text-[10.5px] text-muted-foreground">
            {formatNumber(model.employees.length)} in current scope
          </span>
          <span className="rounded-full border border-success/30 bg-success/10 px-2.5 py-1 text-[10.5px] font-medium text-success">
            {formatNumber(model.summary.availableHeadcount)} on bench
          </span>
        </div>
      </PageHeader>

      <section aria-label="Directory indicators" className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <KpiCard
          label="People in scope"
          value={formatNumber(model.employees.length)}
          hint={`${formatNumber(counts.allocated)} deployed · ${formatNumber(counts.available)} available`}
          icon={Users}
          tone="primary"
          meta={<Contact className="size-3.5 text-muted-foreground" />}
        />
        <KpiCard
          label="Allocated"
          value={formatNumber(counts.allocated)}
          hint="with active project allocation"
          icon={BadgeCheck}
          tone="success"
          meta={
            <span className="text-[9.5px] text-success">
              {formatPercent(counts.allocated / Math.max(1, model.employees.length), 0)}
            </span>
          }
        />
        <KpiCard
          label="Available"
          value={formatNumber(counts.available)}
          hint="ready for redeployment"
          icon={UserRoundCheck}
          tone="info"
          meta={<span className="text-[9.5px] text-muted-foreground">bench</span>}
        />
        <KpiCard
          label="On leave"
          value={formatNumber(counts.leave)}
          hint={`${counts.contractors} contract colleagues in scope`}
          icon={Filter}
          tone="warning"
          meta={<span className="text-[9.5px] text-muted-foreground">excluded from capacity</span>}
        />
      </section>

      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border/60 px-3.5 py-3 sm:px-4">
          <div>
            <h2 className="font-heading text-[13px] font-semibold">People register</h2>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {sorted.length} of {model.employees.length} colleagues match.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <SearchInput
              value={query}
              onChange={(value) => {
                setQuery(value);
                table.resetPage();
              }}
              placeholder="Search name, email, skill, project…"
              label="Search employees"
            />
            <Select
              value={designation}
              onValueChange={(value) => {
                setDesignation((value as Designation | null) ?? "all");
                table.resetPage();
              }}
            >
              <SelectTrigger size="sm" aria-label="Filter by designation" className="bg-card/60">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="all">All designations</SelectItem>
                {DESIGNATIONS.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={status}
              onValueChange={(value) => {
                setStatus((value as EmployeeStatus | null) ?? "all");
                table.resetPage();
              }}
            >
              <SelectTrigger size="sm" aria-label="Filter by status" className="bg-card/60">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="Allocated">Allocated</SelectItem>
                <SelectItem value="Partially Allocated">Partially allocated</SelectItem>
                <SelectItem value="Available">Available</SelectItem>
                <SelectItem value="On Leave">On leave</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={location}
              onValueChange={(value) => {
                setLocation(value ?? "all");
                table.resetPage();
              }}
            >
              <SelectTrigger size="sm" aria-label="Filter by location" className="bg-card/60">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="all">All locations</SelectItem>
                {locations.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="ghost"
              size="xs"
              onClick={clearFilters}
              disabled={!hasLocalFilters}
              className="text-muted-foreground"
            >
              Clear
            </Button>
            {hasPermission("employees.write") ? (
              <Dialog open={addOpen} onOpenChange={setAddOpen}>
                <DialogTrigger render={<Button size="sm" />}>Add employee</DialogTrigger>
                <DialogContent>
                  <DialogHeader><DialogTitle>Add employee</DialogTitle></DialogHeader>
                  <form className="space-y-3" onSubmit={async (e) => {
                    e.preventDefault(); setSaving(true);
                    try {
                      await apiFetch("/employees", { method: "POST", body: JSON.stringify({ ...form, skills: [] }) });
                      toast.success("Employee created");
                      setAddOpen(false);
                      await refresh();
                    } catch (err: any) { toast.error("Create failed", { description: err?.message }); }
                    finally { setSaving(false); }
                  }}>
                    <Input placeholder="Full name" value={form.name} onChange={(e)=>setForm({...form, name:e.target.value})} required />
                    <Input placeholder="Email" type="email" value={form.email} onChange={(e)=>setForm({...form, email:e.target.value})} required />
                    <Input placeholder="Designation" value={form.designation} onChange={(e)=>setForm({...form, designation:e.target.value})} required />
                    <Input placeholder="Location" value={form.location} onChange={(e)=>setForm({...form, location:e.target.value})} required />
                    <Input placeholder="Manager code (FKL-001)" value={form.managerId} onChange={(e)=>setForm({...form, managerId:e.target.value})} />
                    <Input placeholder="Joined on (YYYY-MM-DD)" value={form.joinedOn} onChange={(e)=>setForm({...form, joinedOn:e.target.value})} required />
                    <div className="flex gap-2"><Button type="submit" disabled={saving}>{saving ? "Saving…" : "Create"}</Button><Button type="button" variant="outline" onClick={()=>setAddOpen(false)}>Cancel</Button></div>
                  </form>
                </DialogContent>
              </Dialog>
            ) : null}
          </div>
        </div>

        {pageRows.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={SearchX}
              title="No colleagues match this view"
              description="Try a different designation, status or location, or clear the local filters and search to return to the full directory."
            />
          </div>
        ) : (
          <>
            <Table className="min-w-[1040px] text-xs">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <SortHeader
                    column="name"
                    label="Employee"
                    active={table.sort.column === "name"}
                    direction={table.sort.direction}
                    onSort={table.onSort}
                    className="pl-4"
                  />
                  <SortHeader
                    column="designation"
                    label="Designation"
                    active={table.sort.column === "designation"}
                    direction={table.sort.direction}
                    onSort={table.onSort}
                  />
                  <TableHead>Type</TableHead>
                  <TableHead>Deployment</TableHead>
                  <TableHead>Manager</TableHead>
                  <SortHeader
                    column="allocation"
                    label="Allocation"
                    active={table.sort.column === "allocation"}
                    direction={table.sort.direction}
                    onSort={table.onSort}
                  />
                  <SortHeader
                    column="aht"
                    label="AHT"
                    active={table.sort.column === "aht"}
                    direction={table.sort.direction}
                    onSort={table.onSort}
                    align="right"
                  />
                  <TableHead>Status</TableHead>
                  <SortHeader
                    column="joined"
                    label="Joined"
                    active={table.sort.column === "joined"}
                    direction={table.sort.direction}
                    onSort={table.onSort}
                    align="right"
                    className="pr-4"
                  />
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRows.map((employee) => {
                  const project = employee.currentProjectId
                    ? projectsById.get(employee.currentProjectId)
                    : null;
                  const manager = model.allEmployees.find(
                    (candidate) => candidate.id === employee.managerId,
                  );
                  const efficiency =
                    employee.actualAHT > 0 ? employee.expectedAHT / employee.actualAHT : 1;
                  return (
                    <TableRow
                      key={employee.id}
                      className="group cursor-pointer"
                      onClick={() => {
                        setSelected(employee.id);
                        setDrawerOpen(true);
                      }}
                    >
                      <TableCell className="py-2.5 pl-4">
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            setSelected(employee.id);
                            setDrawerOpen(true);
                          }}
                          className="flex items-center gap-2 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        >
                          <AvatarChip name={employee.name} tint="#c8e7d3" size="sm" />
                          <span className="min-w-0">
                            <span className="block max-w-[180px] truncate text-[11.5px] font-semibold group-hover:text-primary">
                              {employee.name}
                            </span>
                            <span className="block max-w-[180px] truncate text-[9.5px] text-muted-foreground">
                              {employee.id} · {employee.location}
                            </span>
                          </span>
                        </button>
                      </TableCell>
                      <TableCell>
                        <p className="text-[10.5px] font-medium">{employee.designation}</p>
                        <p className="max-w-[150px] truncate text-[9px] text-muted-foreground">
                          {employee.email}
                        </p>
                      </TableCell>
                      <TableCell>
                        <EmploymentBadge type={employee.employmentType} />
                      </TableCell>
                      <TableCell>
                        {project ? (
                          <>
                            <p className="max-w-[190px] truncate text-[10.5px] font-medium">
                              {project.name}
                            </p>
                            <p className="font-mono text-[9px] text-muted-foreground">
                              {project.code}
                            </p>
                          </>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-info/12 px-2 py-0.5 text-[10px] font-semibold text-info">
                            Bench
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        <p className="max-w-[120px] truncate text-[10.5px]">{manager?.name ?? "—"}</p>
                        <p className="text-[9px] text-muted-foreground">{manager?.designation ?? ""}</p>
                      </TableCell>
                      <TableCell className="w-[112px]">
                        <div className="flex items-center gap-2">
                          <ProgressBar
                            value={employee.allocationPercent / 100}
                            label={`${employee.name} allocation`}
                            size="sm"
                            tone={employee.allocationPercent === 0 ? "info" : "primary"}
                          />
                          <span className="w-8 text-right text-[9.5px] font-semibold tabular-nums">
                            {employee.allocationPercent}%
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <p className="metric-numeral text-[10.5px] font-medium">
                          {formatAHT(employee.actualAHT)}
                        </p>
                        <p
                          className={cn(
                            "text-[9px]",
                            efficiency >= 1 ? "text-success" : "text-warning",
                          )}
                        >
                          {formatPercent(efficiency, 0)} effector
                        </p>
                      </TableCell>
                      <TableCell>
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9.5px] font-medium",
                            employee.status === "Available"
                              ? "bg-info/12 text-info"
                              : employee.status === "On Leave"
                                ? "bg-muted text-muted-foreground"
                                : "bg-success/12 text-success",
                          )}
                        >
                          <span
                            className={cn(
                              "status-dot",
                              employee.status === "Available"
                                ? "bg-info"
                                : employee.status === "On Leave"
                                  ? "bg-muted-foreground"
                                  : "bg-success",
                            )}
                          />
                          {employee.status}
                        </span>
                      </TableCell>
                      <TableCell className="pr-4 text-right text-[9.5px] text-muted-foreground">
                        {employee.joinedOn}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <div className="border-t border-border/60">
              <Pagination
                page={safePage}
                pageSize={table.pageSize}
                total={sorted.length}
                onPageChange={table.setPage}
                onPageSizeChange={table.setPageSize}
                pageSizeOptions={[12, 24, 48]}
              />
            </div>
          </>
        )}
      </Panel>

      <EmployeeDrawer
        employeeId={selected}
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
      />
    </div>
  );
}
