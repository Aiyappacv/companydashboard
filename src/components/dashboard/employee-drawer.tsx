"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  BriefcaseBusiness,
  CalendarDays,
  Clock,
  Mail,
  Sparkles,
  Timer,
  Users,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useDashboard } from "@/components/providers/dashboard-provider";
import { AvatarChip } from "@/components/dashboard/avatar";
import { EmploymentBadge, MovementBadge } from "@/components/dashboard/status-badge";
import { ProgressBar } from "@/components/dashboard/progress";
import { ExportButton } from "@/components/dashboard/export-button";
import { computeProjectMetrics } from "@/lib/calculations";
import { formatAHT, formatPercent } from "@/lib/utils/format";
import { diffDays, formatDate } from "@/lib/utils/date";
import { cn } from "@/lib/utils";

export function EmployeeDrawer({
  employeeId,
  open,
  onOpenChange,
}: {
  employeeId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { model, employeesById, projectsById } = useDashboard();
  const employee = employeeId ? employeesById.get(employeeId) : null;

  if (!employee) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="p-0">
          <SheetHeader>
            <SheetTitle>Employee unavailable</SheetTitle>
            <SheetDescription>
              This person is not in the current dataset or has been filtered out.
            </SheetDescription>
          </SheetHeader>
        </SheetContent>
      </Sheet>
    );
  }

  const project = employee.currentProjectId
    ? projectsById.get(employee.currentProjectId)
    : null;
  const previousProject = employee.previousProjectId
    ? projectsById.get(employee.previousProjectId)
    : null;
  const manager = employeesById.get(employee.managerId);
  const projectMetric = project
    ? computeProjectMetrics(
        project,
        model.allEmployees,
        model.asOfDate,
        model.assumptions,
      )
    : null;
  const movements = model.movements
    .filter((movement) => movement.employeeId === employee.id)
    .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate));
  const efficiency =
    employee.actualAHT > 0 ? employee.expectedAHT / employee.actualAHT : 1;
  const allocation = employee.allocationPercent / 100;
  const utilisation =
    employee.weeklyCapacityHours > 0
      ? Math.min(
          1,
          (employee.weeklyCapacityHours - employee.availableCapacityHours) /
            employee.weeklyCapacityHours,
        )
      : 0;
  const display = (value: string | null | undefined) => {
    const text = (value ?? "").trim();
    if (!text || text === "-" || text.toLowerCase() === "n/a") return "—";
    return text;
  };
  const directoryRows: Array<[string, string]> = [
    ["EMP ID", display(employee.sourceEmployeeId)],
    ["Official email", display(employee.officialEmail ?? employee.email)],
    ["Role", display(employee.employmentCategory)],
    ["Designation", display(employee.designation)],
    ["Manager", display(employee.managerName || manager?.name)],
    ["Current project", display(employee.lob || project?.name)],
    ["Work mode", display(employee.workMode)],
    ["Work location", display(employee.normalizedLocation ?? employee.location)],
    ["Start date", display(employee.joinedOn)],
    ["End date", display(employee.employmentEndDate)],
    ["SAP status", display(employee.sapStatus)],
    ["Lifecycle", display(employee.employmentLifecycle)],
    ["1st LWD", display(employee.firstLwd ?? employee.firstLwdRaw)],
    ["2nd LWD", display(employee.secondLwd ?? employee.secondLwdRaw)],
    ["3rd LWD", display(employee.thirdLwd ?? employee.thirdLwdRaw)],
    ["Language", display(employee.language)],
  ];
  const historyBySlot = new Map(
    (employee.projectHistory ?? []).map((history) => [history.slot, history.projectName]),
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full gap-0 bg-background p-0 sm:max-w-[540px]">
        <div className="border-b border-border/70 bg-card/60 px-4 pt-4 pb-3.5 pr-12">
          <div className="flex items-center gap-3">
            <AvatarChip name={employee.name} tint="#c8e7d3" size="lg" />
            <div className="min-w-0 flex-1">
              <SheetHeader className="gap-0.5 p-0">
                <SheetTitle className="text-lg leading-tight">{employee.name}</SheetTitle>
                <SheetDescription className="text-[11.5px]">
                  {employee.designation} · {employee.employmentType} · {employee.location}
                </SheetDescription>
              </SheetHeader>
              <p className="mt-1 flex items-center gap-1 text-[10px] text-muted-foreground">
                <Mail className="size-2.5" /> {employee.email}
              </p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <EmploymentBadge type={employee.employmentType} />
            <span
              className={cn(
                "inline-flex h-6 items-center rounded-full px-2.5 text-[11px] font-semibold ring-1 ring-inset",
                employee.status === "Available"
                  ? "bg-info/12 text-info ring-info/25"
                  : employee.status === "On Leave"
                    ? "bg-muted text-muted-foreground ring-border"
                    : "bg-success/12 text-success ring-success/25",
              )}
            >
              {employee.status}
            </span>
            <span className="rounded-full bg-muted/70 px-2.5 py-1 text-[10.5px] text-muted-foreground">
              {employee.id}
            </span>
            <span className="ml-auto text-[10px] text-muted-foreground">
              Joined {formatDate(employee.joinedOn)}
            </span>
          </div>
        </div>

        <div className="h-[calc(100svh-146px)] overflow-y-auto p-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              {
                label: "Allocation",
                value: formatPercent(allocation, 0),
                sub: `${employee.weeklyCapacityHours - employee.availableCapacityHours}h committed`,
              },
              {
                label: "AHT efficiency",
                value: formatPercent(efficiency, 1),
                sub: `${formatAHT(employee.actualAHT)} vs ${formatAHT(employee.expectedAHT)}`,
              },
              {
                label: "Available",
                value: `${employee.availableCapacityHours}h`,
                sub: "this week",
              },
              {
                label: "Tenure",
                value: `${Math.max(1, Math.round(diffDays(employee.joinedOn, model.asOfDate) / 365))}y`,
                sub: "with HAN DIGITAL",
              },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-xl border border-border/60 bg-card/60 p-2.5"
              >
                <p className="text-[8.5px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                  {stat.label}
                </p>
                <p className="metric-numeral mt-1 text-sm leading-none font-semibold">
                  {stat.value}
                </p>
                <p className="mt-1 truncate text-[8.5px] text-muted-foreground">{stat.sub}</p>
              </div>
            ))}
          </div>

          <section className="mt-4">
            <h3 className="mb-2 font-heading text-[12px] font-semibold">Directory profile</h3>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-xl border border-border/60 bg-card/55 p-3 sm:grid-cols-3">
              {directoryRows.map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-[8.5px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                    {label}
                  </dt>
                  <dd className="mt-0.5 truncate text-[10.5px] font-medium" title={value}>
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="mt-4">
            <h3 className="mb-2 font-heading text-[12px] font-semibold">Project history</h3>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {[1, 2, 3, 4, 5].map((slot) => (
                <div
                  key={slot}
                  className="flex items-center gap-2 rounded-lg border border-border/60 bg-card/50 px-2.5 py-2"
                >
                  <span className="grid size-5 shrink-0 place-items-center rounded-full bg-muted text-[9px] font-semibold text-muted-foreground">
                    {slot}
                  </span>
                  <span className="min-w-0 truncate text-[10.5px]">
                    {display(historyBySlot.get(slot))}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="mt-4 rounded-xl border border-border/60 bg-card/50 p-3">
            <p className="text-[9px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
              Ops comments
            </p>
            <p className="mt-1.5 text-[10.5px] leading-relaxed whitespace-pre-wrap text-foreground/80">
              {display(employee.opsComments)}
            </p>
          </section>

          <section className="mt-4">
            <h3 className="mb-2 font-heading text-[12px] font-semibold">Current deployment</h3>
            {project ? (
              <div className="rounded-xl border border-border/60 bg-card/55 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-[9px] text-muted-foreground">{project.code}</p>
                    <p className="mt-0.5 text-[12px] font-semibold">{project.name}</p>
                    <p className="text-[10px] text-muted-foreground">
                      {project.client} · {project.businessUnit}
                    </p>
                  </div>
                  <Link
                    href={`/projects?project=${project.id}`}
                    className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-primary"
                  >
                    Project <ArrowUpRight className="size-2.5" />
                  </Link>
                </div>
                <div className="mt-3 space-y-2">
                  <div>
                    <div className="mb-1 flex justify-between text-[9.5px] text-muted-foreground">
                      <span>Allocation</span>
                      <span className="font-semibold text-foreground">
                        {employee.allocationPercent}%
                      </span>
                    </div>
                    <ProgressBar
                      value={allocation}
                      label={`${employee.name} allocation`}
                      size="sm"
                      tone={allocation > 0.95 ? "warning" : "primary"}
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[9.5px] text-muted-foreground">
                      <span>Project progress</span>
                      <span className="font-semibold text-foreground">
                        {projectMetric ? formatPercent(projectMetric.actualProgress, 0) : "—"}
                      </span>
                    </div>
                    <ProgressBar
                      value={projectMetric?.actualProgress ?? 0}
                      label={`${project.name} progress`}
                      size="sm"
                      tone={projectMetric?.rag === "delayed" ? "danger" : "success"}
                    />
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-border/60 pt-2 text-[9.5px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <Users className="size-2.5" /> {projectMetric?.totalHeadcount ?? 0} people
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Timer className="size-2.5" /> ETA{" "}
                    {formatDate(project.eta, { day: "2-digit", month: "short" })}
                  </span>
                </div>
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-border/70 px-3 py-4 text-[10.5px] text-muted-foreground">
                {employee.lob
                  ? `Directory current project: ${employee.lob}. No matching project register record is linked yet.`
                  : "On bench and available for redeployment."}
                {previousProject ? ` Last deployed to ${previousProject.name}.` : ""}
              </p>
            )}
          </section>

          <section className="mt-4 grid gap-2 sm:grid-cols-2">
            <div className="rounded-xl border border-border/60 bg-card/55 p-3">
              <p className="text-[9px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                Reporting line
              </p>
              <div className="mt-2 flex items-center gap-2">
                <AvatarChip name={(employee.managerName || manager?.name) ?? "Unassigned"} tint="#f3ddb7" size="sm" />
                <div className="min-w-0">
                  <p className="truncate text-[11px] font-medium">
                    {(employee.managerName || manager?.name) ?? "Unassigned"}
                  </p>
                  <p className="truncate text-[9px] text-muted-foreground">
                    {manager?.designation ?? "—"} · {manager?.location ?? "—"}
                  </p>
                </div>
              </div>
              <p className="mt-2 flex items-center gap-1 text-[9.5px] text-muted-foreground">
                <BriefcaseBusiness className="size-2.5" /> {manager?.email ?? "—"}
              </p>
            </div>
            <div className="rounded-xl border border-border/60 bg-card/55 p-3">
              <p className="text-[9px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                Capacity utilisation
              </p>
              <p className="metric-numeral mt-2 text-lg leading-none font-semibold">
                {formatPercent(utilisation, 0)}
              </p>
              <div className="mt-2">
                <ProgressBar
                  value={utilisation}
                  label="Capacity utilisation"
                  size="sm"
                  tone={utilisation > 0.92 ? "warning" : "success"}
                />
              </div>
              <p className="mt-1.5 flex items-center gap-1 text-[9px] text-muted-foreground">
                <Clock className="size-2.5" /> {employee.availableCapacityHours}h unallocated
              </p>
            </div>
          </section>

          <section className="mt-4">
            <h3 className="mb-2 font-heading text-[12px] font-semibold">Skills</h3>
            <div className="flex flex-wrap gap-1.5">
              {employee.skills.map((skill) => (
                <span
                  key={skill}
                  className="rounded-full border border-border/70 bg-muted/40 px-2 py-0.5 text-[10px] text-foreground/80"
                >
                  {skill}
                </span>
              ))}
              {employee.skills.length === 0 ? (
                <span className="text-[10.5px] text-muted-foreground">
                  No skills recorded.
                </span>
              ) : null}
            </div>
          </section>

          <section className="mt-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-heading text-[12px] font-semibold">Movement timeline</h3>
              <span className="text-[9.5px] text-muted-foreground">
                {movements.length} events
              </span>
            </div>
            {movements.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border/70 px-3 py-3 text-[10.5px] text-muted-foreground">
                No recorded movements. Joined this project directly.
              </p>
            ) : (
              <ol className="relative space-y-2 border-l border-border/70 pl-3">
                {movements.map((movement) => {
                  const from = movement.previousProjectId
                    ? projectsById.get(movement.previousProjectId)?.code
                    : "Bench";
                  const to = movement.newProjectId
                    ? projectsById.get(movement.newProjectId)?.code
                    : "Bench";
                  return (
                    <li key={movement.id} className="relative">
                      <span
                        aria-hidden
                        className="absolute top-2 -left-[17px] size-2 rounded-full border-2 border-card bg-primary"
                      />
                      <div className="rounded-lg border border-border/60 bg-card/50 p-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <MovementBadge type={movement.type} />
                          <span className="text-[10px] font-medium text-muted-foreground">
                            {from} → {to}
                          </span>
                          <span className="ml-auto text-[9px] text-muted-foreground">
                            {formatDate(movement.effectiveDate)}
                          </span>
                        </div>
                        <p className="mt-1 text-[10.5px]">{movement.reason}</p>
                        <p className="mt-0.5 text-[9px] text-muted-foreground">
                          {movement.previousDesignation} → {movement.newDesignation} ·{" "}
                          {movement.allocationBefore}% → {movement.allocationAfter}% · approved by{" "}
                          {movement.approvedBy}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          <section className="mt-4 rounded-xl border border-border/60 bg-card/50 p-3">
            <div className="flex items-start gap-2">
              <Sparkles className="mt-0.5 size-3.5 text-primary" />
              <div>
                <p className="text-[11px] font-semibold">Productivity read</p>
                <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted-foreground">
                  {efficiency >= 1
                    ? `${employee.name.split(" ")[0]} is ${formatPercent(efficiency - 1, 1)} more efficient than the expected handle time. Protect this performance when capacity is redeployed.`
                    : `${employee.name.split(" ")[0]} is ${formatPercent(1 - efficiency, 1)} slower than the expected handle time. A coaching huddle on the largest handle-time drivers would recover ${formatAHT(employee.actualAHT - employee.expectedAHT)} per unit.`}
                </p>
              </div>
            </div>
          </section>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
            <ExportButton
              filename={`${employee.id.toLowerCase()}-profile.csv`}
              label="Export profile"
              rows={[
                {
                  employee_id: employee.id,
                  source_employee_id: employee.sourceEmployeeId ?? "",
                  name: employee.name,
                  designation: employee.designation,
                  role: employee.employmentCategory ?? "",
                  employment_type: employee.employmentType,
                  project: employee.lob || project?.name || "Bench",
                  allocation: formatPercent(allocation, 0),
                  actual_aht: employee.actualAHT,
                  expected_aht: employee.expectedAHT,
                  efficiency: formatPercent(efficiency, 1),
                  location: employee.normalizedLocation ?? employee.location,
                  work_mode: employee.workMode ?? "",
                  start_date: employee.joinedOn,
                  end_date: employee.employmentEndDate ?? "",
                  sap_status: employee.sapStatus ?? "",
                  first_lwd: employee.firstLwd ?? employee.firstLwdRaw ?? "",
                  second_lwd: employee.secondLwd ?? employee.secondLwdRaw ?? "",
                  third_lwd: employee.thirdLwd ?? employee.thirdLwdRaw ?? "",
                  project_1: historyBySlot.get(1) ?? "",
                  project_2: historyBySlot.get(2) ?? "",
                  project_3: historyBySlot.get(3) ?? "",
                  project_4: historyBySlot.get(4) ?? "",
                  project_5: historyBySlot.get(5) ?? "",
                  language: employee.language ?? "",
                  ops_comments: employee.opsComments ?? "",
                  status: employee.status,
                },
              ]}
            />
            <Link
              href="/workforce"
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-2.5 text-[11px] font-medium text-primary-foreground hover:bg-primary/90"
            >
              <CalendarDays className="size-3" /> Workforce view
            </Link>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
