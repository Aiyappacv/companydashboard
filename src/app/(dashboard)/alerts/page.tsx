"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  BellRing,
  CalendarClock,
  CheckCheck,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Filter,
  Info,
  ListFilter,
  Lock,
  Mail,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  UserCheck,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { useDashboard } from "@/components/providers/dashboard-provider";
import { PageHeader, Panel, SectionHeading } from "@/components/dashboard/page-header";
import { AlertStatusBadge, Dot, SeverityBadge } from "@/components/dashboard/status-badge";
import { AvatarChip } from "@/components/dashboard/avatar";
import { DemoBadge } from "@/components/dashboard/demo-badge";
import { ExportButton } from "@/components/dashboard/export-button";
import { NoResults } from "@/components/dashboard/states";
import {
  Pagination,
  SearchInput,
  SortHeader,
  useTableState,
} from "@/components/dashboard/table-tools";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ALERT_CATEGORY_LABELS } from "@/lib/data/demo";
import { formatDate, formatDateTime } from "@/lib/utils/date";
import { cn } from "@/lib/utils";
import type {
  Alert,
  AlertCategory,
  AlertStatus,
  EmailPreview,
  NotificationFrequency,
  NotificationSettings,
  Severity,
} from "@/types";

type AlertSortColumn = "severity" | "title" | "project" | "detected" | "status";

const SEVERITY_ORDER: Record<Severity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

const STATUS_ORDER: Record<AlertStatus, number> = {
  open: 0,
  acknowledged: 1,
  resolved: 2,
};

const SEVERITY_LABELS: Record<Severity, string> = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low",
};

const FREQUENCY_LABELS: Record<NotificationFrequency, string> = {
  immediate: "Immediately",
  hourly: "Hourly digest",
  daily: "Daily digest",
  weekly: "Weekly digest",
};

const SEVERITY_OPTIONS: { value: Severity | "all"; label: string }[] = [
  { value: "all", label: "All severities" },
  { value: "critical", label: "Critical" },
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];

const STATUS_OPTIONS: { value: AlertStatus | "all"; label: string }[] = [
  { value: "all", label: "All statuses" },
  { value: "open", label: "Open" },
  { value: "acknowledged", label: "Acknowledged" },
  { value: "resolved", label: "Resolved" },
];

const FREQUENCY_OPTIONS: { value: NotificationFrequency; label: string }[] = [
  { value: "immediate", label: "Immediately" },
  { value: "hourly", label: "Hourly digest" },
  { value: "daily", label: "Daily digest" },
  { value: "weekly", label: "Weekly digest" },
];

const CATEGORY_OPTIONS: { value: AlertCategory; label: string }[] = (
  Object.keys(ALERT_CATEGORY_LABELS) as AlertCategory[]
).map((value) => ({ value, label: ALERT_CATEGORY_LABELS[value] }));

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

function toIst(iso: string): Date {
  return new Date(new Date(iso).getTime() + (5 * 60 + 30) * 60 * 1000);
}

function detectedDate(iso: string): string {
  const ist = toIst(iso);
  return `${String(ist.getUTCDate()).padStart(2, "0")} ${MONTHS_SHORT[ist.getUTCMonth()]}`;
}

function detectedTime(iso: string): string {
  const ist = toIst(iso);
  const rawHours = ist.getUTCHours();
  const ampm = rawHours >= 12 ? "pm" : "am";
  const hours12 = rawHours % 12 || 12;
  return `${String(hours12).padStart(2, "0")}:${String(ist.getUTCMinutes()).padStart(2, "0")} ${ampm}`;
}

function AlertsFallback() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-28 w-full rounded-2xl" />
      <Skeleton className="h-20 w-full rounded-2xl" />
      <Skeleton className="h-[440px] w-full rounded-2xl" />
      <div className="grid gap-3 xl:grid-cols-12">
        <Skeleton className="h-80 rounded-2xl xl:col-span-5" />
        <Skeleton className="h-80 rounded-2xl xl:col-span-7" />
      </div>
    </div>
  );
}

function PostureTile({
  label,
  value,
  tone,
  hint,
}: {
  label: string;
  value: number;
  tone: "danger" | "warning" | "success" | "neutral" | "info";
  hint?: string;
}) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-border/60 bg-card/55 px-2.5 py-1.5">
      <span className="inline-flex min-w-0 items-center gap-1.5 text-[9px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
        <Dot tone={tone} />
        <span className="truncate">{label}</span>
      </span>
      <span className="metric-numeral shrink-0 text-sm font-semibold tabular-nums" title={hint}>
        {value}
      </span>
    </div>
  );
}

function AlertDetailSheet({
  alertId,
  open,
  onOpenChange,
}: {
  alertId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const {
    alerts,
    projectsById,
    managersById,
    acknowledgeAlert,
    assignAlert,
    resolveAlert,
    reopenAlert,
  } = useDashboard();
  const alert = alertId ? alerts.find((candidate) => candidate.id === alertId) : undefined;
  const project = alert ? projectsById.get(alert.projectId) : undefined;

  const [assigning, setAssigning] = React.useState(false);
  const [assignOwner, setAssignOwner] = React.useState("");
  const [assignNote, setAssignNote] = React.useState("");
  const [resolveOpen, setResolveOpen] = React.useState(false);
  const [resolveNote, setResolveNote] = React.useState("");

  const managers = React.useMemo(
    () => [...managersById.values()].sort((a, b) => a.name.localeCompare(b.name)),
    [managersById],
  );

  if (!alert) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="w-full gap-0 bg-background p-0 sm:max-w-[560px]">
          <SheetHeader className="p-4">
            <SheetTitle>Signal unavailable</SheetTitle>
            <SheetDescription>
              This signal is not in the current dataset or has been filtered out of this scope.
            </SheetDescription>
          </SheetHeader>
        </SheetContent>
      </Sheet>
    );
  }

  const handleAcknowledge = () => {
    acknowledgeAlert(alert.id);
    toast.success("Signal acknowledged", {
      description: `${SEVERITY_LABELS[alert.severity]} · ${alert.title}`,
    });
  };

  const handleAssign = () => {
    if (!assignOwner) return;
    assignAlert(alert.id, assignOwner, assignNote.trim() || undefined);
    setAssigning(false);
    setAssignNote("");
    toast.success("Owner assigned", {
      description: `${alert.title} → ${assignOwner}`,
    });
  };

  const handleResolve = () => {
    resolveAlert(alert.id, resolveNote.trim() || undefined);
    setResolveOpen(false);
    setResolveNote("");
    toast.success("Signal resolved", {
      description: `${alert.title} moved to resolved history.`,
    });
  };

  const handleReopen = () => {
    reopenAlert(alert.id);
    toast.info("Signal reopened", {
      description: `${alert.title} is back in the open queue.`,
    });
  };

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="w-full gap-0 bg-background p-0 sm:max-w-[580px]">
          <div className="shrink-0 border-b border-border/70 bg-card/60 px-4 pt-4 pb-3.5 pr-12">
            <div className="flex flex-wrap items-center gap-1.5">
              <SeverityBadge severity={alert.severity} />
              <AlertStatusBadge status={alert.status} />
              <span className="rounded-md border border-border/70 bg-muted/60 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-muted-foreground">
                {project?.code ?? "—"}
              </span>
              <span className="ml-auto text-[9.5px] text-muted-foreground">
                Detected {formatDateTime(alert.detectedAt)}
              </span>
            </div>
            <SheetHeader className="mt-2 gap-1 p-0">
              <SheetTitle className="text-base leading-snug">{alert.title}</SheetTitle>
              <SheetDescription className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                <span>{project?.name ?? alert.projectId}</span>
                <span>·</span>
                <span>{project?.client ?? "Client unavailable"}</span>
                <span>·</span>
                <span>{ALERT_CATEGORY_LABELS[alert.category]}</span>
              </SheetDescription>
            </SheetHeader>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <div className="space-y-4">
              <section>
                <p className="text-[9px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                  What happened
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-foreground/85">
                  {alert.description}
                </p>
              </section>

              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-border/60 bg-card/55 p-2.5">
                  <p className="text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                    Observed metric
                  </p>
                  <p className="metric-numeral mt-1 text-sm leading-none font-semibold">
                    {alert.metric}
                  </p>
                </div>
                <div className="rounded-xl border border-border/60 bg-card/55 p-2.5">
                  <p className="text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                    Threshold
                  </p>
                  <p className="mt-1 text-[11px] leading-tight font-medium">{alert.threshold}</p>
                </div>
              </div>

              <section className="rounded-xl border border-primary/25 bg-primary/5 p-3">
                <p className="text-[9px] font-semibold tracking-[0.12em] text-primary uppercase">
                  Recommended action
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-foreground/85">
                  {alert.recommendedAction}
                </p>
              </section>

              <section>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-heading text-[12px] font-semibold">Workflow</h3>
                  <span className="inline-flex items-center gap-1.5 text-[9.5px] text-muted-foreground">
                    <UserCheck className="size-3" /> Owner · {alert.owner}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {alert.status === "open" ? (
                    <Button variant="outline" size="sm" onClick={handleAcknowledge}>
                      <CheckCheck className="size-3.5" /> Acknowledge
                    </Button>
                  ) : null}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setAssignOwner(alert.owner);
                      setAssignNote("");
                      setAssigning((current) => !current);
                    }}
                  >
                    <UserCheck className="size-3.5" />
                    {alert.status === "resolved" ? "Reassign" : "Assign owner"}
                  </Button>
                  {alert.status !== "resolved" ? (
                    <Button size="sm" onClick={() => setResolveOpen(true)}>
                      <CircleCheck className="size-3.5" /> Resolve
                    </Button>
                  ) : (
                    <Button size="sm" onClick={handleReopen}>
                      <RotateCcw className="size-3.5" /> Reopen
                    </Button>
                  )}
                </div>

                {assigning ? (
                  <div className="mt-2 rounded-xl border border-border/70 bg-muted/20 p-2.5">
                    <p className="text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                      Assign to a manager or owner
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-end gap-1.5">
                      <Select
                        value={assignOwner}
                        onValueChange={(value) => setAssignOwner(value ?? alert.owner)}
                      >
                        <SelectTrigger
                          size="sm"
                          aria-label="Assign signal owner"
                          className="min-w-0 flex-1 bg-card/60"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent align="start">
                          {managers.map((manager) => (
                            <SelectItem key={manager.id} value={manager.name}>
                              {manager.name} · {manager.role}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button size="sm" onClick={handleAssign} disabled={!assignOwner}>
                        Assign
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setAssigning(false);
                          setAssignNote("");
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                    <Input
                      value={assignNote}
                      onChange={(event) => setAssignNote(event.target.value)}
                      placeholder="Optional handover note…"
                      aria-label="Assignment note"
                      className="mt-2 h-7 bg-card/60 text-[11px]"
                    />
                  </div>
                ) : null}
              </section>

              <section>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-heading text-[12px] font-semibold">History</h3>
                  <span className="text-[9.5px] text-muted-foreground">
                    {alert.history.length} {alert.history.length === 1 ? "event" : "events"}
                  </span>
                </div>
                {alert.history.length === 0 ? (
                  <p className="mt-2 rounded-lg border border-dashed border-border/70 px-3 py-3 text-[10.5px] text-muted-foreground">
                    No history has been recorded for this signal yet.
                  </p>
                ) : (
                  <ol className="relative mt-2 ml-1 border-l border-border/70 pl-3.5">
                    {[...alert.history].reverse().map((event) => (
                      <li key={event.id} className="relative pb-3 last:pb-0">
                        <span
                          aria-hidden
                          className="absolute top-1.5 -left-[19px] size-2 rounded-full border-2 border-card bg-primary"
                        />
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span className="text-[10.5px] font-semibold">{event.action}</span>
                          <span className="text-[9px] text-muted-foreground">by {event.actor}</span>
                          <span className="ml-auto text-[9px] text-muted-foreground tabular-nums">
                            {formatDateTime(event.at)}
                          </span>
                        </div>
                        {event.note ? (
                          <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                            {event.note}
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                )}
              </section>

              <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-3">
                <Link
                  href={`/projects?project=${alert.projectId}`}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-[10px] font-medium hover:bg-muted"
                >
                  Project detail <ChevronRight className="size-2.5" />
                </Link>
                <Link
                  href="/capacity"
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-[10px] font-medium hover:bg-muted"
                >
                  Capacity planner <ChevronRight className="size-2.5" />
                </Link>
              </div>

              <p className="text-[9px] leading-relaxed text-muted-foreground">
                Demo workflow — status, ownership and history are held in this browser session and
                reset on reload.
              </p>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      <AlertDialog open={resolveOpen} onOpenChange={setResolveOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Resolve this signal?</AlertDialogTitle>
            <AlertDialogDescription>
              The signal will move to resolved history. The underlying project metric is not changed
              by this demo workflow.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Textarea
            value={resolveNote}
            onChange={(event) => setResolveNote(event.target.value)}
            placeholder="Optional resolution note for the history…"
            aria-label="Resolution note"
            className="min-h-16 text-[11px]"
          />
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleResolve}>Resolve signal</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function NotificationSettingsPanel() {
  const { notificationSettings, updateNotificationSettings, saveNotificationSettings } = useDashboard();
  const [draft, setDraft] = React.useState<NotificationSettings>(notificationSettings);
  const dirty = JSON.stringify(draft) !== JSON.stringify(notificationSettings);

  const patch = (value: Partial<NotificationSettings>) => {
    setDraft((current) => ({ ...current, ...value }));
  };

  const toggleCategory = (category: AlertCategory, checked: boolean) => {
    setDraft((current) => ({
      ...current,
      enabledCategories: checked
        ? Array.from(new Set([...current.enabledCategories, category]))
        : current.enabledCategories.filter((candidate) => candidate !== category),
    }));
  };

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    updateNotificationSettings(draft);
    try {
      await saveNotificationSettings(draft);
      toast.success("Routing rules updated", { description: "Notification settings saved to the database." });
    } catch (err: unknown) {
      toast.error("Save failed", { description: err instanceof Error ? err.message : "Could not save routing rules." });
    }
  };

  const discard = () => {
    setDraft(notificationSettings);
  };

  return (
    <Panel className="p-4 xl:col-span-5">
      <SectionHeading
        title="Notification routing"
        description="Demo configuration for signal emails. UI only — no email is sent and no credentials are stored."
        action={
          <span className="inline-flex items-center gap-1 rounded-full border border-warning/40 bg-warning/12 px-2 py-0.5 text-[8.5px] font-bold tracking-wide">
            <SlidersHorizontal className="size-2.5" /> UI ONLY
          </span>
        }
      />

      <form onSubmit={save} className="mt-3 space-y-3">
        <div>
          <Label htmlFor="company-email" className="text-[10.5px] font-medium">
            Company email
          </Label>
          <Input
            id="company-email"
            type="email"
            value={draft.companyEmail}
            onChange={(event) => patch({ companyEmail: event.target.value })}
            placeholder="ops-alerts@fallkm.tech"
            className="mt-1 h-7 bg-card/60 text-[11px]"
          />
          <p className="mt-1 text-[9px] text-muted-foreground">
            Used only to render the preview below.
          </p>
        </div>

        <fieldset>
          <legend className="text-[10px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            Enabled categories
          </legend>
          <div className="mt-1.5 grid grid-cols-2 gap-1">
            {CATEGORY_OPTIONS.map((category) => (
              <label
                key={category.value}
                htmlFor={`notify-${category.value}`}
                className="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-border/60 bg-card/45 px-2 py-1.5 text-[10.5px] transition-colors hover:bg-muted/50"
              >
                <Checkbox
                  id={`notify-${category.value}`}
                  checked={draft.enabledCategories.includes(category.value)}
                  onCheckedChange={(checked) => toggleCategory(category.value, checked)}
                />
                <span className="truncate">{category.label}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label htmlFor="minimum-severity" className="text-[10.5px] font-medium">
              Minimum severity
            </Label>
            <Select
              value={draft.minimumSeverity}
              onValueChange={(value) =>
                patch({ minimumSeverity: (value as Severity | null) ?? "high" })
              }
            >
              <SelectTrigger
                id="minimum-severity"
                size="sm"
                aria-label="Minimum severity to notify"
                className="mt-1 w-full bg-card/60"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="start">
                {SEVERITY_OPTIONS.filter((option) => option.value !== "all").map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="notification-frequency" className="text-[10.5px] font-medium">
              Frequency
            </Label>
            <Select
              value={draft.frequency}
              onValueChange={(value) =>
                patch({ frequency: (value as NotificationFrequency | null) ?? "immediate" })
              }
            >
              <SelectTrigger
                id="notification-frequency"
                size="sm"
                aria-label="Notification frequency"
                className="mt-1 w-full bg-card/60"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="start">
                {FREQUENCY_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label htmlFor="escalation-minutes" className="text-[10.5px] font-medium">
              Escalate after (mins)
            </Label>
            <Input
              id="escalation-minutes"
              type="number"
              min={0}
              max={1440}
              value={draft.escalationAfterMinutes}
              onChange={(event) =>
                patch({ escalationAfterMinutes: Number(event.target.value) || 0 })
              }
              className="mt-1 h-7 bg-card/60 text-[11px]"
            />
          </div>
          <div>
            <Label htmlFor="escalation-recipients" className="text-[10.5px] font-medium">
              Escalation recipients
            </Label>
            <Input
              id="escalation-recipients"
              value={draft.escalationRecipients}
              onChange={(event) => patch({ escalationRecipients: event.target.value })}
              placeholder="name@fallkm.tech, …"
              className="mt-1 h-7 bg-card/60 text-[11px]"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-card/45 px-2.5 py-2">
            <div className="min-w-0">
              <Label htmlFor="include-project-details" className="text-[10.5px] font-medium">
                Include project details
              </Label>
              <p className="mt-0.5 text-[9px] text-muted-foreground">
                Add AHT, production and ETA to the preview.
              </p>
            </div>
            <Switch
              id="include-project-details"
              size="sm"
              checked={draft.includeProjectDetails}
              onCheckedChange={(checked) => patch({ includeProjectDetails: checked })}
            />
          </div>

          <div className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-card/45 px-2.5 py-2">
            <div className="min-w-0">
              <Label htmlFor="send-critical-immediately" className="text-[10.5px] font-medium">
                Send critical immediately
              </Label>
              <p className="mt-0.5 text-[9px] text-muted-foreground">
                Bypass digest frequency for critical signals.
              </p>
            </div>
            <Switch
              id="send-critical-immediately"
              size="sm"
              checked={draft.sendCriticalImmediately}
              onCheckedChange={(checked) => patch({ sendCriticalImmediately: checked })}
            />
          </div>

          <div className="rounded-lg border border-border/60 bg-card/45 px-2.5 py-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <Label htmlFor="quiet-hours-enabled" className="text-[10.5px] font-medium">
                  Quiet hours
                </Label>
                <p className="mt-0.5 text-[9px] text-muted-foreground">
                  Suppress non-critical notifications overnight.
                </p>
              </div>
              <Switch
                id="quiet-hours-enabled"
                size="sm"
                checked={draft.quietHoursEnabled}
                onCheckedChange={(checked) => patch({ quietHoursEnabled: checked })}
              />
            </div>
            {draft.quietHoursEnabled ? (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="quiet-start" className="text-[9.5px] font-medium">
                    From
                  </Label>
                  <Input
                    id="quiet-start"
                    type="time"
                    value={draft.quietHoursStart}
                    onChange={(event) => patch({ quietHoursStart: event.target.value })}
                    className="mt-1 h-7 bg-card/60 text-[11px]"
                  />
                </div>
                <div>
                  <Label htmlFor="quiet-end" className="text-[9.5px] font-medium">
                    To
                  </Label>
                  <Input
                    id="quiet-end"
                    type="time"
                    value={draft.quietHoursEnd}
                    onChange={(event) => patch({ quietHoursEnd: event.target.value })}
                    className="mt-1 h-7 bg-card/60 text-[11px]"
                  />
                </div>
              </div>
            ) : null}
          </div>
        </div>

        <p className="flex items-start gap-1.5 rounded-lg border border-info/30 bg-info/5 px-2.5 py-2 text-[9.5px] leading-relaxed text-muted-foreground">
          <Info className="mt-0.5 size-3 shrink-0 text-info" />
          <span>
            This is a preview-only configuration surface. Nothing is emailed, no SMTP credentials
            are stored, and changes live in this browser session.
          </span>
        </p>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5">
          <span
            className={cn(
              "inline-flex items-center gap-1 text-[9.5px]",
              dirty ? "font-semibold text-warning" : "text-muted-foreground",
            )}
            aria-live="polite"
          >
            {dirty ? (
              <>
                <CircleAlert className="size-3" /> Unsaved changes
              </>
            ) : (
              <>
                <CircleCheck className="size-3" /> Saved in this session
              </>
            )}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={discard}
              disabled={!dirty}
            >
              Discard
            </Button>
            <Button type="submit" size="sm" disabled={!dirty}>
              Save routing rules
            </Button>
          </div>
        </div>
      </form>
    </Panel>
  );
}

function EmailPreviewPanel({ asOf }: { asOf: string }) {
  const {
    alerts,
    projectsById,
    notificationSettings,
    buildEmailPreview,
  } = useDashboard();
  const [selectedAlertId, setSelectedAlertId] = React.useState<string | null>(null);
  const [previewNonce, setPreviewNonce] = React.useState(0);

  const sortedAlerts = React.useMemo(
    () =>
      [...alerts].sort(
        (a, b) =>
          SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
          STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
          b.detectedAt.localeCompare(a.detectedAt),
      ),
    [alerts],
  );

  const defaultAlertId = React.useMemo(
    () =>
      (sortedAlerts.find((alert) => alert.status !== "resolved") ?? sortedAlerts[0])?.id ?? "",
    [sortedAlerts],
  );

  const previewAlert =
    sortedAlerts.find(
      (alert) => alert.id === (selectedAlertId ?? defaultAlertId),
    ) ??
    sortedAlerts.find((alert) => alert.id === defaultAlertId) ??
    null;

  const preview: EmailPreview | null = React.useMemo(() => {
    // previewNonce deliberately invalidates the memo so Refresh produces a new generatedAt.
    void previewNonce;
    return previewAlert ? buildEmailPreview(previewAlert) : null;
  }, [previewAlert, previewNonce, buildEmailPreview]);

  const project = previewAlert ? projectsById.get(previewAlert.projectId) : undefined;

  const refresh = () => {
    setPreviewNonce((current) => current + 1);
    toast.info("Preview refreshed", {
      description: "Generated timestamp updated. No email was sent.",
    });
  };

  return (
    <Panel className="flex flex-col p-4 xl:col-span-7">
      <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border/60 pb-3">
        <SectionHeading
          title="Critical email preview"
          description="Most severe open signal selected by default. Refresh to regenerate the timestamp."
        />
        <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto">
          <Select
            value={previewAlert?.id ?? defaultAlertId}
            onValueChange={(value) => setSelectedAlertId(value ?? null)}
          >
            <SelectTrigger
              size="sm"
              aria-label="Signal to preview by email"
              className="min-w-0 flex-1 bg-card/60 sm:w-[18rem] sm:flex-none"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {sortedAlerts.map((alert) => (
                <SelectItem key={alert.id} value={alert.id}>
                  [{SEVERITY_LABELS[alert.severity]}] {alert.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" size="sm" onClick={refresh} disabled={!previewAlert}>
            <RefreshCw className="size-3" /> Refresh
          </Button>
        </div>
      </div>

      <div className="mt-3 flex-1">
        {!preview || !previewAlert ? (
          <div className="grid min-h-64 place-items-center rounded-xl border border-dashed border-border/70 bg-muted/20 p-6 text-center">
            <div>
              <Mail className="mx-auto size-5 text-muted-foreground" />
              <p className="mt-2 text-xs font-semibold">No signal selected for preview</p>
              <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                Choose a signal above to render the routing email.
              </p>
            </div>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-border/70 bg-card/65">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/30 px-3.5 py-2">
              <span className="inline-flex items-center gap-1.5 text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                <Lock className="size-3" /> Preview only
              </span>
              <span className="inline-flex items-center gap-1.5 text-[9px] text-muted-foreground">
                <Mail className="size-3" /> No email is sent
              </span>
            </div>

            <div className="p-3.5 sm:p-4">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/50 pb-2.5">
                <div className="min-w-0">
                  <p className="text-[8.5px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                    From
                  </p>
                  <p className="mt-0.5 text-[10.5px] font-medium break-words">{preview.from}</p>
                  <p className="mt-1.5 text-[8.5px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                    To
                  </p>
                  <p className="mt-0.5 text-[10.5px] font-medium break-words">{preview.to}</p>
                </div>
                <SeverityBadge severity={preview.severity} />
              </div>

              <h3 className="mt-2.5 font-heading text-[13px] leading-snug font-semibold">
                {preview.subject}
              </h3>
              <p className="mt-1.5 text-[10.5px] leading-relaxed text-muted-foreground">
                {preview.intro}
              </p>

              <dl className="mt-2.5 divide-y divide-border/50 overflow-hidden rounded-lg border border-border/60 bg-background/40">
                {preview.rows.map((row) => (
                  <div
                    key={row.label}
                    className="grid grid-cols-[6.5rem_1fr] gap-2 px-2.5 py-1.5 text-[10px] sm:grid-cols-[8rem_1fr]"
                  >
                    <dt className="font-medium text-muted-foreground">{row.label}</dt>
                    <dd className="min-w-0 break-words font-medium">{row.value}</dd>
                  </div>
                ))}
              </dl>

              <div className="mt-2.5 rounded-lg border border-primary/25 bg-primary/5 p-2.5">
                <p className="text-[9px] font-semibold tracking-[0.1em] text-primary uppercase">
                  Recommended action
                </p>
                <p className="mt-0.5 text-[10.5px] leading-relaxed text-foreground/85">
                  {preview.recommendedAction}
                </p>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border/50 pt-2 text-[9px] text-muted-foreground">
                <span suppressHydrationWarning>
                  Generated {formatDateTime(preview.generatedAt)}
                </span>
                <span>
                  Snapshot {formatDate(asOf)} · minimum{" "}
                  {SEVERITY_LABELS[notificationSettings.minimumSeverity]} ·{" "}
                  {FREQUENCY_LABELS[notificationSettings.frequency]}
                </span>
              </div>
              {project ? (
                <p className="mt-1 text-[9px] text-muted-foreground">
                  Routing context: {project.code} · {project.client} · owner {previewAlert.owner}
                </p>
              ) : null}
            </div>
          </div>
        )}
      </div>

      <p className="mt-2.5 flex items-start gap-1.5 text-[9px] leading-relaxed text-muted-foreground">
        <Info className="mt-0.5 size-3 shrink-0 text-info" />
        <span>
          Preview is rendered from the shared demo dataset and your current routing rules. No
          outbound email, webhook or credential is created.
        </span>
      </p>
    </Panel>
  );
}

function AlertsView() {
  const {
    model,
    alerts,
    openAlerts,
    alertCounts,
    projectsById,
    activeFilterCount,
    resetFilters,
  } = useDashboard();
  const searchParams = useSearchParams();

  const [query, setQuery] = React.useState("");
  const [severityFilter, setSeverityFilter] = React.useState<Severity | "all">("all");
  const [statusFilter, setStatusFilter] = React.useState<AlertStatus | "all">("all");
  const [categoryFilter, setCategoryFilter] = React.useState<AlertCategory | "all">("all");
  const [projectFilter, setProjectFilter] = React.useState<string | "all">(
    () => searchParams.get("project") ?? "all",
  );
  const [detailAlertId, setDetailAlertId] = React.useState<string | null>(
    () => searchParams.get("alert"),
  );
  const [detailOpen, setDetailOpen] = React.useState<boolean>(
    () => Boolean(searchParams.get("alert")),
  );
  const table = useTableState<AlertSortColumn>("severity");

  const projectOptions = React.useMemo(() => {
    const ids = new Set(alerts.map((alert) => alert.projectId));
    return [...ids]
      .flatMap((id) => {
        const project = projectsById.get(id);
        return project ? [project] : [];
      })
      .sort((a, b) => a.code.localeCompare(b.code));
  }, [alerts, projectsById]);

  const severityCounts = React.useMemo(
    () =>
      alerts.reduce(
        (accumulator, alert) => {
          accumulator[alert.severity] += 1;
          return accumulator;
        },
        { critical: 0, high: 0, medium: 0, low: 0 } as Record<Severity, number>,
      ),
    [alerts],
  );

  const filtered = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return alerts.filter((alert) => {
      if (severityFilter !== "all" && alert.severity !== severityFilter) return false;
      if (statusFilter !== "all" && alert.status !== statusFilter) return false;
      if (categoryFilter !== "all" && alert.category !== categoryFilter) return false;
      if (projectFilter !== "all" && alert.projectId !== projectFilter) return false;
      if (!needle) return true;
      const project = projectsById.get(alert.projectId);
      return `${alert.title} ${alert.description} ${alert.owner} ${alert.metric} ${alert.threshold} ${
        ALERT_CATEGORY_LABELS[alert.category]
      } ${project?.code ?? ""} ${project?.name ?? ""} ${project?.client ?? ""}`
        .toLowerCase()
        .includes(needle);
    });
  }, [
    alerts,
    query,
    severityFilter,
    statusFilter,
    categoryFilter,
    projectFilter,
    projectsById,
  ]);

  const sorted = React.useMemo(() => {
    const direction = table.sort.direction === "asc" ? 1 : -1;
    const value = (alert: Alert): string | number => {
      switch (table.sort.column) {
        case "severity":
          return SEVERITY_ORDER[alert.severity];
        case "title":
          return alert.title.toLowerCase();
        case "project":
          return projectsById.get(alert.projectId)?.code ?? "";
        case "detected":
          return alert.detectedAt;
        case "status":
          return STATUS_ORDER[alert.status];
      }
    };

    return [...filtered].sort((a, b) => {
      const left = value(a);
      const right = value(b);
      if (typeof left === "number" && typeof right === "number") {
        if (left === right) return b.detectedAt.localeCompare(a.detectedAt);
        return (left - right) * direction;
      }
      if (left === right) {
        return (
          SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
          b.detectedAt.localeCompare(a.detectedAt)
        );
      }
      return String(left).localeCompare(String(right)) * direction;
    });
  }, [filtered, table.sort, projectsById]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / table.pageSize));
  const safePage = Math.min(table.page, pageCount);
  const pageRows = sorted.slice((safePage - 1) * table.pageSize, safePage * table.pageSize);

  const localFilterCount = [
    query.trim().length > 0,
    severityFilter !== "all",
    statusFilter !== "all",
    categoryFilter !== "all",
    projectFilter !== "all",
  ].filter(Boolean).length;

  const openDetail = (id: string) => {
    setDetailAlertId(id);
    setDetailOpen(true);
  };

  const resetLocal = () => {
    setQuery("");
    setSeverityFilter("all");
    setStatusFilter("all");
    setCategoryFilter("all");
    setProjectFilter("all");
    table.resetPage();
  };

  const resetScope = () => {
    resetFilters();
    resetLocal();
  };

  const exportRows = sorted.map((alert) => {
    const project = projectsById.get(alert.projectId);
    const latest = alert.history[alert.history.length - 1];
    return {
      alert_id: alert.id,
      severity: alert.severity,
      status: alert.status,
      category: ALERT_CATEGORY_LABELS[alert.category],
      title: alert.title,
      project_code: project?.code ?? "",
      project: project?.name ?? "",
      client: project?.client ?? "",
      owner: alert.owner,
      detected_at: alert.detectedAt,
      metric: alert.metric,
      threshold: alert.threshold,
      description: alert.description,
      recommended_action: alert.recommendedAction,
      history_count: alert.history.length,
      latest_history_at: latest?.at ?? "",
      latest_actor: latest?.actor ?? "",
      latest_action: latest?.action ?? "",
    };
  });

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Signal centre · Alerts & issues"
        title="Alerts & Issues"
        description="A deterministic demo snapshot of every delivery, capacity, productivity and operational signal. Critical signals surface first; open a row to inspect the metric, recommended action, ownership and full history."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={resetScope}>
              <RotateCcw className="size-3.5" /> Reset scope
            </Button>
            <ExportButton
              filename="fallkm-alerts.xlsx"
              rows={exportRows}
              label="Export filtered alerts"
            />
          </>
        }
      >
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border/60 bg-card/55 px-3.5 py-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <BellRing className="size-3.5 text-primary" /> Signal Centre
            </span>
            <DemoBadge />
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <CalendarClock className="size-3" /> Snapshot {formatDateTime(model.asOf)} IST
            </span>
            <span className="hidden items-center gap-1.5 text-muted-foreground sm:inline-flex">
              <Filter className="size-3" />
              {activeFilterCount > 0
                ? `${activeFilterCount} top-bar ${activeFilterCount === 1 ? "filter" : "filters"} active`
                : "Full programme in scope"}
            </span>
            <span
              className="ml-auto inline-flex items-center gap-1.5 text-[10.5px] text-muted-foreground"
              aria-live="polite"
            >
              <span className="status-dot bg-success" />
              <span className="font-semibold text-foreground">{openAlerts.length}</span> open ·{" "}
              <span className="font-semibold text-foreground">{alerts.length}</span> total
            </span>
          </div>

          <div
            aria-label="Signal counts by severity and status"
            className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 xl:grid-cols-7"
          >
            <PostureTile label="Critical" value={severityCounts.critical} tone="danger" />
            <PostureTile label="High" value={severityCounts.high} tone="danger" />
            <PostureTile label="Medium" value={severityCounts.medium} tone="warning" />
            <PostureTile label="Low" value={severityCounts.low} tone="neutral" />
            <PostureTile label="Open" value={alertCounts.open} tone="danger" />
            <PostureTile
              label="Acknowledged"
              value={alertCounts.acknowledged}
              tone="warning"
            />
            <PostureTile label="Resolved" value={alertCounts.resolved} tone="success" />
          </div>
        </div>
      </PageHeader>

      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border/60 px-3.5 py-3 sm:px-4">
          <SectionHeading
            title="Signal register"
            description={`${sorted.length} of ${alerts.length} signals match the current view. Critical severity is sorted first by default.`}
          />
          <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto">
            <SearchInput
              value={query}
              onChange={(value) => {
                setQuery(value);
                table.resetPage();
              }}
              placeholder="Search signal, project or owner…"
              label="Search signals"
              className="w-full sm:w-56"
            />
            <Select
              value={severityFilter}
              onValueChange={(value) => {
                setSeverityFilter((value as Severity | null) ?? "all");
                table.resetPage();
              }}
            >
              <SelectTrigger
                size="sm"
                aria-label="Filter by severity"
                className="max-w-[9.5rem] bg-card/60"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                {SEVERITY_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={statusFilter}
              onValueChange={(value) => {
                setStatusFilter((value as AlertStatus | null) ?? "all");
                table.resetPage();
              }}
            >
              <SelectTrigger
                size="sm"
                aria-label="Filter by status"
                className="max-w-[9.5rem] bg-card/60"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                {STATUS_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={categoryFilter}
              onValueChange={(value) => {
                setCategoryFilter((value as AlertCategory | null) ?? "all");
                table.resetPage();
              }}
            >
              <SelectTrigger
                size="sm"
                aria-label="Filter by category"
                className="max-w-[11rem] bg-card/60"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="all">All categories</SelectItem>
                {CATEGORY_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={projectFilter}
              onValueChange={(value) => {
                setProjectFilter(value ?? "all");
                table.resetPage();
              }}
            >
              <SelectTrigger
                size="sm"
                aria-label="Filter by project"
                className="max-w-[10.5rem] bg-card/60"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="all">All projects</SelectItem>
                {projectOptions.map((project) => (
                  <SelectItem key={project.id} value={project.id}>
                    {project.code} · {project.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="ghost"
              size="xs"
              onClick={resetLocal}
              className="text-muted-foreground"
              disabled={localFilterCount === 0}
            >
              <ListFilter className="size-3" /> Reset
            </Button>
          </div>
        </div>

        {pageRows.length === 0 ? (
          <div className="p-4">
            <NoResults query={query} onReset={resetLocal} />
          </div>
        ) : (
          <>
            <Table className="min-w-[1020px] text-xs">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <SortHeader
                    column="severity"
                    label="Severity"
                    active={table.sort.column === "severity"}
                    direction={table.sort.direction}
                    onSort={table.onSort}
                    className="w-[96px] pl-4"
                  />
                  <SortHeader
                    column="title"
                    label="Signal"
                    active={table.sort.column === "title"}
                    direction={table.sort.direction}
                    onSort={table.onSort}
                  />
                  <SortHeader
                    column="project"
                    label="Project"
                    active={table.sort.column === "project"}
                    direction={table.sort.direction}
                    onSort={table.onSort}
                  />
                  <SortHeader
                    column="detected"
                    label="Detected"
                    active={table.sort.column === "detected"}
                    direction={table.sort.direction}
                    onSort={table.onSort}
                  />
                  <TableHead>Owner</TableHead>
                  <TableHead>Metric vs threshold</TableHead>
                  <SortHeader
                    column="status"
                    label="Status"
                    active={table.sort.column === "status"}
                    direction={table.sort.direction}
                    onSort={table.onSort}
                  />
                  <TableHead className="pr-4 text-right">
                    <span className="sr-only">Inspect</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRows.map((alert) => {
                  const project = projectsById.get(alert.projectId);
                  return (
                    <TableRow
                      key={alert.id}
                      className="group cursor-pointer"
                      onClick={() => openDetail(alert.id)}
                    >
                      <TableCell className="py-2.5 pl-4">
                        <SeverityBadge severity={alert.severity} />
                      </TableCell>
                      <TableCell className="max-w-[300px] whitespace-normal">
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            openDetail(alert.id);
                          }}
                          className="max-w-full text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        >
                          <p className="line-clamp-2 text-[11.5px] leading-snug font-semibold group-hover:text-primary">
                            {alert.title}
                          </p>
                          <p className="mt-0.5 text-[9px] text-muted-foreground">
                            {ALERT_CATEGORY_LABELS[alert.category]}
                          </p>
                        </button>
                      </TableCell>
                      <TableCell>
                        <p className="font-mono text-[9px] text-muted-foreground">
                          {project?.code ?? "—"}
                        </p>
                        <p className="max-w-[160px] truncate text-[10.5px]">
                          {project?.name ?? "Project unavailable"}
                        </p>
                      </TableCell>
                      <TableCell>
                        <p className="text-[10px] font-medium">{detectedDate(alert.detectedAt)}</p>
                        <p className="text-[9px] text-muted-foreground">
                          {detectedTime(alert.detectedAt)} IST
                        </p>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <AvatarChip name={alert.owner} size="xs" />
                          <span className="max-w-[110px] truncate text-[10.5px]">{alert.owner}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <p className="metric-numeral text-[10.5px] font-semibold">{alert.metric}</p>
                        <p className="max-w-[190px] truncate text-[9px] text-muted-foreground">
                          threshold {alert.threshold}
                        </p>
                      </TableCell>
                      <TableCell>
                        <AlertStatusBadge status={alert.status} />
                      </TableCell>
                      <TableCell className="pr-4 text-right">
                        <ChevronRight className="ml-auto size-3.5 text-muted-foreground/50 group-hover:text-primary" />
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
              />
            </div>
          </>
        )}
      </Panel>

      <div className="grid gap-3 xl:grid-cols-12">
        <NotificationSettingsPanel />
        <EmailPreviewPanel asOf={model.asOfDate} />
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        {[
          {
            title: "How signals are detected",
            body: "ETA, headcount, AHT, progress and data-freshness thresholds are recomputed from the shared model on every load — never hand-set.",
            icon: Zap,
          },
          {
            title: "Escalation policy",
            body: "Critical signals bypass digest frequency when immediate delivery is enabled. Quiet hours suppress non-critical notifications only.",
            icon: ShieldAlert,
          },
          {
            title: "Demo boundary",
            body: "Status changes, ownership and history are session state. The preview never sends email, stores credentials or calls an external service.",
            icon: Lock,
          },
        ].map((entry) => {
          const Icon = entry.icon;
          return (
            <div
              key={entry.title}
              className="flex items-start gap-2.5 rounded-xl border border-border/60 bg-card/50 p-3"
            >
              <span className="neu-inset grid size-7 shrink-0 place-items-center rounded-lg text-primary">
                <Icon className="size-3.5" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold">{entry.title}</p>
                <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                  {entry.body}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      <AlertDetailSheet
        alertId={detailAlertId}
        open={detailOpen}
        onOpenChange={(open) => setDetailOpen(open)}
      />
    </div>
  );
}

export default function AlertsPage() {
  return (
    <React.Suspense fallback={<AlertsFallback />}>
      <AlertsView />
    </React.Suspense>
  );
}
