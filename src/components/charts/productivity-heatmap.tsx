"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import type { HeatmapCell } from "@/types";

function cellTone(variance: number): string {
  if (variance >= 10) return "bg-success text-success-foreground";
  if (variance >= 4) return "bg-success/55 text-foreground";
  if (variance >= 0) return "bg-success/22 text-foreground";
  if (variance > -4) return "bg-warning/25 text-foreground";
  if (variance > -10) return "bg-warning/55 text-foreground";
  return "bg-danger/65 text-danger-foreground";
}

export function ProductivityHeatmap({ cells }: { cells: HeatmapCell[] }) {
  const { weeks, employees } = React.useMemo(() => {
    const weekLabels: string[] = [];
    const employeeMap = new Map<string, { name: string; values: Map<string, number> }>();
    cells.forEach((cell) => {
      if (!weekLabels.includes(cell.weekLabel)) weekLabels.push(cell.weekLabel);
      const entry = employeeMap.get(cell.employeeId) ?? {
        name: cell.employeeName,
        values: new Map<string, number>(),
      };
      entry.values.set(cell.weekLabel, cell.variance);
      employeeMap.set(cell.employeeId, entry);
    });
    return {
      weeks: weekLabels,
      employees: [...employeeMap.entries()].map(([id, entry]) => ({
        id,
        name: entry.name,
        values: entry.values,
      })),
    };
  }, [cells]);

  if (cells.length === 0) {
    return (
      <div className="grid h-40 place-items-center text-xs text-muted-foreground">
        No employee-level productivity data in this scope.
      </div>
    );
  }

  return (
    <div>
      <div className="overflow-x-auto">
        <div className="min-w-[520px]">
          <div
            className="grid items-end gap-1"
            style={{ gridTemplateColumns: `124px repeat(${weeks.length}, minmax(0, 1fr))` }}
          >
            <span className="text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
              Employee
            </span>
            {weeks.map((week) => (
              <span
                key={week}
                className="text-center text-[8.5px] font-semibold tracking-wide text-muted-foreground"
              >
                {week}
              </span>
            ))}
          </div>

          <div className="mt-1 space-y-1">
            {employees.map((employee) => (
              <div
                key={employee.id}
                className="grid items-center gap-1"
                style={{ gridTemplateColumns: `124px repeat(${weeks.length}, minmax(0, 1fr))` }}
              >
                <span className="truncate pr-1 text-[9.5px] text-foreground/80">
                  {employee.name}
                </span>
                {weeks.map((week) => {
                  const value = employee.values.get(week) ?? 0;
                  return (
                    <span
                      key={week}
                      title={`${employee.name} · ${week}: ${value > 0 ? "+" : ""}${value.toFixed(1)}% vs expected handle time`}
                      aria-label={`${employee.name}, ${week}, ${value > 0 ? "plus" : ""}${value.toFixed(1)} percent variance`}
                      className={cn(
                        "grid h-6 place-items-center rounded-[4px] text-[8.5px] font-semibold tabular-nums transition-transform hover:scale-105 hover:ring-1 hover:ring-ring",
                        cellTone(value),
                      )}
                    >
                      {value > 0 ? "+" : ""}
                      {Math.round(value)}
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-border/60 pt-2 text-[9px] text-muted-foreground">
        <span className="font-semibold text-foreground/80">Variance vs expected:</span>
        {[
          { label: "≤ −10%", className: "bg-danger/65" },
          { label: "−10 to −4%", className: "bg-warning/55" },
          { label: "−4 to 0%", className: "bg-warning/25" },
          { label: "0 to +4%", className: "bg-success/22" },
          { label: "4 to +10%", className: "bg-success/55" },
          { label: "≥ +10%", className: "bg-success" },
        ].map((step) => (
          <span key={step.label} className="inline-flex items-center gap-1">
            <span className={cn("size-2.5 rounded-[3px]", step.className)} />
            {step.label}
          </span>
        ))}
        <span className="ml-auto text-muted-foreground/80">
          Positive = faster than expected handle time.
        </span>
      </div>
    </div>
  );
}
