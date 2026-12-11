"use client";

import * as React from "react";
import { CalendarRange, Check, SlidersHorizontal, X } from "lucide-react";
import { useDashboard } from "@/components/providers/dashboard-provider";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { DESIGNATIONS, PROJECT_MANAGERS } from "@/lib/services";
import { DATE_RANGE_OPTIONS } from "@/lib/utils/date";
import { cn } from "@/lib/utils";
import type { DateRangePreset, Designation, EmploymentType } from "@/types";

function Field({
  label,
  children,
  htmlFor,
}: {
  label: string;
  children: React.ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className="space-y-1.5">
      <label
        htmlFor={htmlFor}
        className="text-[10px] font-semibold tracking-[0.12em] text-muted-foreground uppercase"
      >
        {label}
      </label>
      {children}
    </div>
  );
}

export function DateRangeSelect({ compact = false }: { compact?: boolean }) {
  const { filters, setFilters } = useDashboard();

  return (
    <Select
      value={filters.dateRange}
      onValueChange={(value) =>
        setFilters({ dateRange: (value as DateRangePreset | null) ?? "all" })
      }
    >
      <SelectTrigger
        size={compact ? "sm" : "default"}
        className="h-8 gap-2 border-border/80 bg-card/70 pl-2.5 text-xs font-medium shadow-none"
        aria-label="Date range"
      >
        <CalendarRange aria-hidden className="size-3.5 text-muted-foreground" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        {DATE_RANGE_OPTIONS.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function FilterPopover() {
  const { filters, setFilters, resetFilters, activeFilterCount, model } = useDashboard();
  const [open, setOpen] = React.useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            className={cn(
              "h-8 gap-1.5 border-border/80 bg-card/70 px-2.5 text-xs shadow-none",
              activeFilterCount > 0 && "border-primary/30 bg-primary/8 text-foreground",
            )}
            aria-label={`Filters${activeFilterCount ? `, ${activeFilterCount} active` : ""}`}
          />
        }
      >
        <SlidersHorizontal aria-hidden className="size-3.5" />
        <span className="hidden sm:inline">Filters</span>
        {activeFilterCount > 0 ? (
          <span className="grid size-4 place-items-center rounded-full bg-primary text-[9px] font-bold text-primary-foreground">
            {activeFilterCount}
          </span>
        ) : null}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[19rem] p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="font-heading text-[13px] font-semibold">Portfolio filters</p>
            <p className="text-[11px] text-muted-foreground">
              Applies to every view and KPI.
            </p>
          </div>
          {activeFilterCount > 0 ? (
            <Button
              variant="ghost"
              size="xs"
              onClick={resetFilters}
              className="text-muted-foreground"
            >
              <X className="size-3" /> Reset
            </Button>
          ) : null}
        </div>
        <Separator className="my-1" />
        <div className="grid gap-3">
          <Field label="Project">
            <Select
              value={filters.projectId}
              onValueChange={(value) => setFilters({ projectId: value ?? "all" })}
            >
              <SelectTrigger className="w-full" aria-label="Filter by project">
                <SelectValue placeholder="All projects" />
              </SelectTrigger>
              <SelectContent align="start" alignItemWithTrigger={false}>
                <SelectItem value="all">All projects</SelectItem>
                {model.allProjects.map((project) => (
                  <SelectItem key={project.id} value={project.id}>
                    {project.code} · {project.client}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field label="Designation">
            <Select
              value={filters.designation}
              onValueChange={(value) =>
                setFilters({ designation: (value as Designation | null) ?? "all" })
              }
            >
              <SelectTrigger className="w-full" aria-label="Filter by designation">
                <SelectValue placeholder="All designations" />
              </SelectTrigger>
              <SelectContent align="start" alignItemWithTrigger={false}>
                <SelectItem value="all">All designations</SelectItem>
                {DESIGNATIONS.map((designation) => (
                  <SelectItem key={designation} value={designation}>
                    {designation}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field label="Manager">
            <Select
              value={filters.managerId}
              onValueChange={(value) => setFilters({ managerId: value ?? "all" })}
            >
              <SelectTrigger className="w-full" aria-label="Filter by manager">
                <SelectValue placeholder="All managers" />
              </SelectTrigger>
              <SelectContent align="start" alignItemWithTrigger={false}>
                <SelectItem value="all">All managers</SelectItem>
                {PROJECT_MANAGERS.map((manager) => (
                  <SelectItem key={manager.employeeId} value={manager.employeeId}>
                    {manager.name} · {manager.role}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field label="Employment type">
            <Select
              value={filters.employmentType}
              onValueChange={(value) =>
                setFilters({ employmentType: (value as EmploymentType | "SupportStaff" | null) ?? "all" })
              }
            >
              <SelectTrigger className="w-full" aria-label="Filter by employment type">
                <SelectValue placeholder="All types" />
              </SelectTrigger>
              <SelectContent align="start" alignItemWithTrigger={false}>
                <SelectItem value="all">All types</SelectItem>
                <SelectItem value="FTE">FTE only</SelectItem>
                <SelectItem value="Contract">Contract only</SelectItem>
                <SelectItem value="SupportStaff">Support Staff (Audit Team / Manager)</SelectItem>
                <SelectItem value="Other">Other only</SelectItem>
              </SelectContent>
            </Select>
          </Field>

          <Field label="Date range">
            <Select
              value={filters.dateRange}
              onValueChange={(value) =>
                setFilters({ dateRange: (value as DateRangePreset | null) ?? "all" })
              }
            >
              <SelectTrigger className="w-full" aria-label="Filter by date range">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="start" alignItemWithTrigger={false}>
                {DATE_RANGE_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        <div className="mt-1 flex items-center justify-between gap-2 border-t border-border/60 pt-2.5">
          <span className="inline-flex items-center gap-1 text-[10.5px] text-muted-foreground">
            <Check className="size-3" /> {model.projects.length} projects ·{" "}
            {model.employees.length} people
          </span>
          <Button size="xs" onClick={() => setOpen(false)}>
            Apply
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
