import * as React from "react";
import { cn } from "@/lib/utils";
import { formatPercent } from "@/lib/utils/format";

export function ProgressBar({
  value,
  tone = "primary",
  label,
  className,
  size = "md",
}: {
  value: number;
  tone?: "primary" | "success" | "warning" | "danger" | "info";
  label: string;
  className?: string;
  size?: "sm" | "md";
}) {
  const pct = Math.max(0, Math.min(1, value));
  const toneClass = {
    primary: "bg-primary",
    success: "bg-success",
    warning: "bg-warning",
    danger: "bg-danger",
    info: "bg-info",
  }[tone];

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct * 100)}
      aria-valuetext={`${Math.round(pct * 100)} percent`}
      className={cn(
        "w-full overflow-hidden rounded-full bg-muted shadow-[inset_0_1px_2px_var(--shadow-dark)]",
        size === "sm" ? "h-1" : "h-1.5",
        className,
      )}
    >
      <div
        className={cn("h-full rounded-full transition-[width] duration-700 ease-out", toneClass)}
        style={{ width: `${pct * 100}%` }}
      />
    </div>
  );
}

export function ComparisonBar({
  planned,
  actual,
  label,
  className,
  showLabels = true,
  size = "md",
}: {
  planned: number;
  actual: number;
  label: string;
  className?: string;
  showLabels?: boolean;
  size?: "sm" | "md";
}) {
  const plannedPct = Math.max(0, Math.min(1, planned));
  const actualPct = Math.max(0, Math.min(1, actual));
  const behind = actualPct < plannedPct - 0.003;
  const actualTone = behind
    ? plannedPct - actualPct > 0.08
      ? "bg-danger"
      : "bg-warning"
    : "bg-success";

  return (
    <div className={cn("w-full", className)}>
      <div
        className={cn(
          "relative w-full overflow-hidden rounded-full bg-muted shadow-[inset_0_1px_2px_var(--shadow-dark)]",
          size === "sm" ? "h-1.5" : "h-2",
        )}
        role="img"
        aria-label={`${label}: actual ${formatPercent(actualPct, 0)}, planned ${formatPercent(plannedPct, 0)}`}
      >
        <div
          className={cn("h-full rounded-full transition-[width] duration-700 ease-out", actualTone)}
          style={{ width: `${actualPct * 100}%` }}
        />
        <div
          className="absolute inset-y-[-2px] w-[2px] rounded-full bg-foreground/70"
          style={{ left: `calc(${plannedPct * 100}% - 1px)` }}
        />
      </div>
      {showLabels ? (
        <div className="mt-1 flex items-center justify-between gap-2 text-[10.5px] text-muted-foreground">
          <span className="tabular-nums">
            <span className={cn("font-semibold", behind ? "text-warning" : "text-success")}>
              {formatPercent(actualPct, 0)}
            </span>{" "}
            actual
          </span>
          <span className="tabular-nums">{formatPercent(plannedPct, 0)} planned</span>
        </div>
      ) : null}
    </div>
  );
}

export function MeterRow({
  label,
  value,
  max,
  suffix,
  tone = "primary",
}: {
  label: string;
  value: number;
  max: number;
  suffix?: string;
  tone?: "primary" | "success" | "warning" | "danger" | "info";
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="metric-numeral font-semibold">
          {value}
          {suffix ? <span className="ml-0.5 text-[10px] text-muted-foreground">{suffix}</span> : null}
        </span>
      </div>
      <ProgressBar value={max ? value / max : 0} tone={tone} label={label} size="sm" />
    </div>
  );
}
