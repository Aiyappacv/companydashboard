import type { LucideIcon } from "lucide-react";
import {
  ArrowDownRight,
  ArrowRightLeft,
  ArrowUpRight,
  BadgeCheck,
  CircleAlert,
  CircleCheck,
  CircleDot,
  CirclePause,
  Clock,
  LogOut,
  Minus,
  MinusCircle,
  OctagonAlert,
  Scale,
  ShieldAlert,
  Sparkles,
  TriangleAlert,
  UserPlus,
  UserRoundCheck,
  Wrench,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type {
  AlertStatus,
  EmploymentType,
  MilestoneStatus,
  MovementType,
  Priority,
  RagStatus,
  RecommendationType,
  Severity,
} from "@/types";

type Tone = "success" | "warning" | "danger" | "neutral" | "info" | "primary";

const toneClasses: Record<Tone, string> = {
  success: "bg-success/12 text-success ring-success/25 [&_svg]:text-success",
  warning:
    "bg-warning/16 text-foreground ring-warning/35 [&_svg]:text-warning",
  danger: "bg-danger/10 text-danger ring-danger/25 [&_svg]:text-danger",
  neutral: "bg-muted/80 text-muted-foreground ring-border [&_svg]:text-muted-foreground",
  info: "bg-info/12 text-info ring-info/25 [&_svg]:text-info",
  primary: "bg-primary/10 text-primary ring-primary/20 [&_svg]:text-primary",
};

const base =
  "inline-flex h-6 w-fit shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-semibold tracking-wide ring-1 ring-inset whitespace-nowrap";

interface BadgeShellProps {
  tone: Tone;
  icon?: LucideIcon;
  children: React.ReactNode;
  className?: string;
  label?: string;
}

function BadgeShell({ tone, icon: Icon, children, className, label }: BadgeShellProps) {
  return (
    <span
      className={cn(base, toneClasses[tone], className)}
      aria-label={label}
      title={label}
    >
      {Icon ? <Icon aria-hidden className="size-3" strokeWidth={2.4} /> : null}
      {children}
    </span>
  );
}

export function RagBadge({ rag, className }: { rag: RagStatus; className?: string }) {
  if (rag === "on_track") {
    return (
      <BadgeShell tone="success" icon={CircleCheck} className={className} label="Status: on track">
        On track
      </BadgeShell>
    );
  }
  if (rag === "at_risk") {
    return (
      <BadgeShell tone="warning" icon={TriangleAlert} className={className} label="Status: at risk">
        At risk
      </BadgeShell>
    );
  }
  return (
    <BadgeShell tone="danger" icon={OctagonAlert} className={className} label="Status: delayed">
      Delayed
    </BadgeShell>
  );
}

export function SeverityBadge({
  severity,
  className,
  showLabel = true,
}: {
  severity: Severity;
  className?: string;
  showLabel?: boolean;
}) {
  // Contract Alerts use only High/Medium/Low. Any legacy "critical" is displayed as High.
  const normalized: Severity = severity === "critical" ? "high" : severity;
  const config: Record<Severity, { tone: Tone; icon: LucideIcon; label: string }> = {
    critical: { tone: "danger", icon: ShieldAlert, label: "High" },
    high: { tone: "danger", icon: ShieldAlert, label: "High" },
    medium: { tone: "warning", icon: TriangleAlert, label: "Medium" },
    low: { tone: "neutral", icon: CircleDot, label: "Low" },
  };
  const entry = config[normalized];
  return (
    <BadgeShell
      tone={entry.tone}
      icon={entry.icon}
      className={className}
      label={`Severity: ${entry.label}`}
    >
      {showLabel ? entry.label : normalized}
    </BadgeShell>
  );
}

export function AlertStatusBadge({
  status,
  className,
}: {
  status: AlertStatus;
  className?: string;
}) {
  const config: Record<AlertStatus, { tone: Tone; icon: LucideIcon; label: string }> = {
    open: { tone: "danger", icon: CircleAlert, label: "Open" },
    acknowledged: { tone: "warning", icon: Clock, label: "Acknowledged" },
    resolved: { tone: "success", icon: CircleCheck, label: "Resolved" },
  };
  const entry = config[status];
  return (
    <BadgeShell tone={entry.tone} icon={entry.icon} className={className}>
      {entry.label}
    </BadgeShell>
  );
}

export function EmploymentBadge({
  type,
  className,
}: {
  type: EmploymentType;
  className?: string;
}) {
  const tone = type === "FTE" ? "primary" : type === "Contract" ? "neutral" : "warning";
  const icon = type === "FTE" ? BadgeCheck : CircleDot;
  return (
    <BadgeShell tone={tone} icon={icon} className={className} label={`Employment type: ${type}`}>
      {type}
    </BadgeShell>
  );
}

export function RecommendationBadge({
  recommendation,
  className,
}: {
  recommendation: RecommendationType;
  className?: string;
}) {
  const config: Record<
    RecommendationType,
    { tone: Tone; icon: LucideIcon; label: string }
  > = {
    add: { tone: "warning", icon: UserPlus, label: "Add capacity" },
    reduce: { tone: "info", icon: MinusCircle, label: "Reduce capacity" },
    maintain: { tone: "success", icon: UserRoundCheck, label: "Maintain" },
    investigate: { tone: "neutral", icon: Wrench, label: "Investigate" },
  };
  const entry = config[recommendation];
  return (
    <BadgeShell tone={entry.tone} icon={entry.icon} className={className}>
      {entry.label}
    </BadgeShell>
  );
}

export function MovementBadge({
  type,
  className,
}: {
  type: MovementType;
  className?: string;
}) {
  const config: Record<MovementType, { tone: Tone; icon: LucideIcon; label: string }> = {
    transfer: { tone: "info", icon: ArrowRightLeft, label: "Transfer" },
    promotion: { tone: "success", icon: Sparkles, label: "Promotion" },
    allocation_change: { tone: "primary", icon: Scale, label: "Allocation change" },
    onboarding: { tone: "success", icon: UserPlus, label: "Onboarding" },
    release: { tone: "neutral", icon: LogOut, label: "Release" },
  };
  const entry = config[type];
  return (
    <BadgeShell tone={entry.tone} icon={entry.icon} className={className}>
      {entry.label}
    </BadgeShell>
  );
}

export function MilestoneBadge({
  status,
  className,
}: {
  status: MilestoneStatus;
  className?: string;
}) {
  const config: Record<MilestoneStatus, { tone: Tone; icon: LucideIcon; label: string }> = {
    complete: { tone: "success", icon: CircleCheck, label: "Complete" },
    in_progress: { tone: "info", icon: Clock, label: "In progress" },
    pending: { tone: "neutral", icon: CircleDot, label: "Pending" },
    missed: { tone: "danger", icon: CircleAlert, label: "Missed" },
  };
  const entry = config[status];
  return (
    <BadgeShell tone={entry.tone} icon={entry.icon} className={className}>
      {entry.label}
    </BadgeShell>
  );
}

export function PriorityBadge({
  priority,
  className,
}: {
  priority: Priority;
  className?: string;
}) {
  const config: Record<Priority, { tone: Tone; icon: LucideIcon; label: string }> = {
    high: { tone: "danger", icon: ShieldAlert, label: "High priority" },
    medium: { tone: "warning", icon: TriangleAlert, label: "Medium priority" },
    low: { tone: "neutral", icon: CirclePause, label: "Low priority" },
  };
  const entry = config[priority];
  return (
    <BadgeShell tone={entry.tone} icon={entry.icon} className={className}>
      {entry.label.replace(" priority", "")}
    </BadgeShell>
  );
}

const dotTone: Record<Tone, string> = {
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  neutral: "bg-muted-foreground/50",
  info: "bg-info",
  primary: "bg-primary",
};

export function Dot({ tone = "neutral", className }: { tone?: Tone; className?: string }) {
  return <span aria-hidden className={cn("status-dot", dotTone[tone], className)} />;
}

export function StatusText({
  tone,
  children,
  className,
}: {
  tone: Tone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium", className)}>
      <Dot tone={tone} />
      {children}
    </span>
  );
}

export function TrendPill({
  direction,
  value,
  invert = false,
  label,
}: {
  direction: "up" | "down" | "flat";
  value: string;
  invert?: boolean;
  label?: string;
}) {
  const positive =
    direction === "flat" ? false : invert ? direction === "down" : direction === "up";
  const Icon = direction === "up" ? ArrowUpRight : direction === "down" ? ArrowDownRight : Minus;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums",
        direction === "flat"
          ? "bg-muted text-muted-foreground"
          : positive
            ? "bg-success/12 text-success"
            : "bg-danger/10 text-danger",
      )}
      title={label}
    >
      <Icon aria-hidden className="size-3" />
      {value}
    </span>
  );
}
