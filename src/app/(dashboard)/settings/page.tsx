"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "@/components/providers/theme-provider";
import type { LucideIcon } from "lucide-react";
import {
  ArrowUpRight,
  BellRing,
  Check,
  CircleAlert,
  Clock,
  Database,
  Download,
  Eye,
  Filter,
  Gauge,
  Info,
  Lock,
  Mail,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sun,
  Undo2,
} from "lucide-react";
import { toast } from "sonner";
import { useDashboard } from "@/components/providers/dashboard-provider";
import { PageHeader, Panel, SectionHeading } from "@/components/dashboard/page-header";
import { ExportButton } from "@/components/dashboard/export-button";
import { Dot, SeverityBadge } from "@/components/dashboard/status-badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ALERT_CATEGORY_LABELS, DEFAULT_NOTIFICATION_SETTINGS } from "@/lib/data/demo";
import { downloadFile, formatPercent } from "@/lib/utils/format";
import { DATE_RANGE_OPTIONS, formatDateTime } from "@/lib/utils/date";
import { cn } from "@/lib/utils";
import type {
  Alert,
  AlertCategory,
  EmailPreview,
  NotificationFrequency,
  NotificationSettings,
  Severity,
} from "@/types";

type ThemeChoice = "light" | "dark" | "system";

const CATEGORY_ORDER: AlertCategory[] = [
  "eta_risk",
  "headcount_shortage",
  "excess_capacity",
  "aht_threshold",
  "progress_behind",
  "utilization",
  "missing_update",
  "operational",
];

const CATEGORY_DESCRIPTIONS: Record<AlertCategory, string> = {
  eta_risk: "Forecast completion moves beyond the committed project ETA.",
  headcount_shortage: "Required capacity exceeds the allocated pod by the add threshold.",
  excess_capacity: "Allocated capacity materially exceeds the remaining demand.",
  aht_threshold: "Actual handle time drifts outside the configured AHT tolerance.",
  progress_behind: "Production progress falls behind the elapsed schedule.",
  utilization: "Pod utilisation moves outside the target operating band.",
  missing_update: "A project misses its expected update or governance cadence.",
  operational: "Other delivery, quality or governance exceptions.",
};

const SEVERITY_OPTIONS: {
  value: Severity;
  label: string;
  description: string;
}[] = [
  {
    value: "critical",
    label: "High",
    description: "Immediate escalation, with an optional bypass for quiet hours.",
  },
  {
    value: "high",
    label: "High",
    description: "Material delivery or capacity risk that needs a same-day response.",
  },
  {
    value: "medium",
    label: "Medium",
    description: "Watch-list variance worth a review in the next working block.",
  },
  {
    value: "low",
    label: "Low",
    description: "Informational or housekeeping signals with no immediate action.",
  },
];

const SEVERITY_LABELS: Record<Severity, string> = {
  critical: "High",
  high: "High",
  medium: "Medium",
  low: "Low",
};

const FREQUENCY_OPTIONS: {
  value: NotificationFrequency;
  label: string;
  description: string;
}[] = [
  {
    value: "immediate",
    label: "Immediate",
    description: "Every qualifying signal would trigger a separate message.",
  },
  {
    value: "hourly",
    label: "Hourly digest",
    description: "Batch qualifying signals into one message every hour.",
  },
  {
    value: "daily",
    label: "Daily digest",
    description: "One consolidated summary at the end of each working day.",
  },
  {
    value: "weekly",
    label: "Weekly digest",
    description: "One weekly roll-up for lower-urgency categories.",
  },
];

const FREQUENCY_LABELS: Record<NotificationFrequency, string> = {
  immediate: "Immediate",
  hourly: "Hourly digest",
  daily: "Daily digest",
  weekly: "Weekly digest",
};

const THEME_OPTIONS: {
  value: ThemeChoice;
  label: string;
  description: string;
  icon: LucideIcon;
}[] = [
  {
    value: "light",
    label: "Light",
    description: "Warm paper surfaces for bright rooms and daytime reviews.",
    icon: Sun,
  },
  {
    value: "dark",
    label: "Dark",
    description: "Low-light command view with tonal contrast.",
    icon: Moon,
  },
  {
    value: "system",
    label: "System",
    description: "Follow the operating-system appearance automatically.",
    icon: Monitor,
  },
];

function settingsSignature(settings: NotificationSettings): string {
  return JSON.stringify({
    ...settings,
    enabledCategories: [...settings.enabledCategories].sort(),
  });
}

function SettingsField({
  id,
  label,
  hint,
  children,
  className,
}: {
  id?: string;
  label: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label
        htmlFor={id}
        className="text-[10px] font-semibold tracking-[0.12em] text-muted-foreground uppercase"
      >
        {label}
      </Label>
      {children}
      {hint ? (
        <p id={id ? `${id}-hint` : undefined} className="text-[10px] leading-relaxed text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function ToggleRow({
  id,
  label,
  description,
  checked,
  onCheckedChange,
  badge,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  badge?: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-xl border border-border/60 bg-muted/20 p-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <Label htmlFor={id} className="text-[11.5px] leading-snug font-semibold">
            {label}
          </Label>
          {badge}
        </div>
        <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">{description}</p>
      </div>
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={onCheckedChange}
        aria-label={label}
        className="mt-0.5"
      />
    </div>
  );
}

function MinutesInput({
  id,
  value,
  onChange,
}: {
  id: string;
  value: number;
  onChange: (value: number) => void;
}) {
  const commit = (raw: string, input: HTMLInputElement) => {
    const parsed = Number(raw);
    const next = Number.isFinite(parsed)
      ? Math.min(240, Math.max(5, Math.round(parsed)))
      : value;
    input.value = String(next);
    if (next !== value) onChange(next);
  };

  return (
    <div className="relative">
      <Input
        key={value}
        id={id}
        type="number"
        inputMode="numeric"
        min={5}
        max={240}
        step={5}
        defaultValue={String(value)}
        onChange={(event) => {
          const raw = event.target.value;
          const parsed = Number(raw);
          if (
            raw.trim() !== "" &&
            Number.isFinite(parsed) &&
            parsed >= 5 &&
            parsed <= 240
          ) {
            onChange(Math.round(parsed));
          }
        }}
        onBlur={(event) => commit(event.target.value, event.currentTarget)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit(event.currentTarget.value, event.currentTarget);
          }
        }}
        aria-describedby={`${id}-hint`}
        className="bg-card/60 pr-14"
      />
      <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[10px] text-muted-foreground">
        minutes
      </span>
    </div>
  );
}

function ThemeCard({
  option,
  active,
  mounted,
}: {
  option: (typeof THEME_OPTIONS)[number];
  active: boolean;
  mounted: boolean;
}) {
  const Icon = option.icon;
  return (
    <label
      htmlFor={`theme-${option.value}`}
      className={cn(
        "group flex cursor-pointer flex-col gap-3 rounded-xl border p-3 transition-colors",
        active
          ? "border-primary/40 bg-primary/6"
          : "border-border/60 bg-card/45 hover:border-primary/20 hover:bg-muted/35",
        !mounted && "opacity-75",
      )}
    >
      <span className="flex items-start justify-between gap-2">
        <span
          className={cn(
            "neu-inset grid size-8 place-items-center rounded-lg",
            active ? "text-primary" : "text-muted-foreground",
          )}
        >
          <Icon className="size-4" />
        </span>
        <RadioGroupItem
          id={`theme-${option.value}`}
          value={option.value}
          aria-label={`${option.label} theme`}
        />
      </span>
      <span>
        <span className="flex items-center gap-1.5 text-[11.5px] font-semibold">
          {option.label}
          {active ? <Check className="size-3 text-primary" /> : null}
        </span>
        <span className="mt-0.5 block text-[10px] leading-relaxed text-muted-foreground">
          {option.description}
        </span>
      </span>
    </label>
  );
}

function NotificationPreview({
  settings,
  preview,
  alerts,
  alertId,
  onSelectAlert,
  onRebuild,
  enabledCategories,
}: {
  settings: NotificationSettings;
  preview: EmailPreview;
  alerts: Alert[];
  alertId: string;
  onSelectAlert: (id: string) => void;
  onRebuild: () => void;
  enabledCategories: AlertCategory[];
}) {
  const recipientCount = settings.escalationRecipients
    .split(",")
    .map((recipient) => recipient.trim())
    .filter(Boolean).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-heading text-[13px] font-semibold">Live delivery preview</h3>
          <p className="mt-0.5 text-[10.5px] text-muted-foreground">
            Updates instantly as you edit. Nothing leaves this browser.
          </p>
        </div>
        <Button variant="outline" size="xs" onClick={onRebuild} className="gap-1 bg-card/70">
          <Eye className="size-3" /> Rebuild
        </Button>
      </div>

      <div className="rounded-xl border border-border/60 bg-card/70 p-3">
        <div className="flex items-center gap-1.5 text-[9px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
          <Mail className="size-3" /> Recipient
        </div>
        <p className="mt-1 break-all text-[11.5px] font-semibold">
          {settings.companyEmail || "Not configured"}
        </p>

        <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2 text-[10px]">
          <div>
            <p className="text-muted-foreground">Minimum severity</p>
            <div className="mt-1">
              <SeverityBadge severity={settings.minimumSeverity} />
            </div>
          </div>
          <div>
            <p className="text-muted-foreground">Frequency</p>
            <p className="mt-1 font-semibold">{FREQUENCY_LABELS[settings.frequency]}</p>
          </div>
          <div>
            <p className="text-muted-foreground">Escalation</p>
            <p className="mt-1 font-semibold">
              {settings.escalationAfterMinutes} min · {recipientCount} recipient
              {recipientCount === 1 ? "" : "s"}
            </p>
          </div>
          <div>
            <p className="text-muted-foreground">Quiet hours</p>
            <p className="mt-1 font-semibold">
              {settings.quietHoursEnabled
                ? `${settings.quietHoursStart}–${settings.quietHoursEnd}`
                : "Off"}
            </p>
          </div>
        </div>

        <div className="mt-2.5 border-t border-border/50 pt-2">
          <p className="text-[10px] text-muted-foreground">
            Categories enabled{" "}
            <span className="font-semibold text-foreground">
              {enabledCategories.length}/{CATEGORY_ORDER.length}
            </span>
          </p>
          <div className="mt-1 flex flex-wrap gap-1">
            {enabledCategories.length === 0 ? (
              <span className="text-[10px] font-medium text-warning">
                None — no email would qualify.
              </span>
            ) : (
              enabledCategories.map((category) => (
                <span
                  key={category}
                  className="rounded-full border border-border/70 bg-muted/40 px-1.5 py-0.5 text-[9px]"
                >
                  {ALERT_CATEGORY_LABELS[category]}
                </span>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-border/60 bg-card/80">
        <div className="border-b border-border/60 bg-muted/30 px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="inline-flex items-center gap-1 text-[9px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
              <Eye className="size-3" /> Preview only
            </span>
            {alerts.length > 0 ? (
              <Select value={alertId} onValueChange={(value) => onSelectAlert(value ?? alertId)}>
                <SelectTrigger
                  size="sm"
                  aria-label="Signal to preview"
                  className="h-6 w-full max-w-[14rem] bg-card text-[10px] sm:w-auto"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="end">
                  {alerts.map((alert) => (
                    <SelectItem key={alert.id} value={alert.id}>
                      {alert.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <span className="text-[9.5px] text-muted-foreground">Synthetic signal</span>
            )}
          </div>
          <p className="mt-1.5 break-words text-[11px] font-semibold">{preview.subject}</p>
          <p className="mt-0.5 break-all text-[9.5px] text-muted-foreground">
            To {preview.to || "—"} · From {preview.from}
          </p>
        </div>

        <div className="p-3">
          <SeverityBadge severity={preview.severity} />
          <p className="mt-2 text-[10.5px] leading-relaxed text-foreground/85">{preview.intro}</p>

          <dl className="mt-2 space-y-1">
            {preview.rows.map((row) => (
              <div
                key={row.label}
                className="flex items-start justify-between gap-3 border-b border-border/35 pb-1 last:border-b-0 last:pb-0"
              >
                <dt className="shrink-0 text-[9.5px] text-muted-foreground">{row.label}</dt>
                <dd className="min-w-0 text-right text-[9.5px] font-medium break-words">
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>

          <div className="mt-2 rounded-lg border border-primary/20 bg-primary/6 p-2">
            <p className="text-[8.5px] font-semibold tracking-[0.1em] text-primary uppercase">
              Recommended action
            </p>
            <p className="mt-0.5 text-[10px] leading-relaxed text-foreground/85">
              {preview.recommendedAction}
            </p>
          </div>

          <p className="mt-2 text-[9px] text-muted-foreground">
            Generated locally from the demo snapshot. No email was sent.
          </p>
        </div>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const router = useRouter();
  const {
    model,
    filters,
    resetFilters,
    alerts,
    notificationSettings,
    updateNotificationSettings,
    saveNotificationSettings,
    buildEmailPreview,
  } = useDashboard();
  const { theme, setTheme, resolvedTheme } = useTheme();

  const mounted = React.useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const [savedSnapshot, setSavedSnapshot] = React.useState(() =>
    settingsSignature(notificationSettings),
  );
  const [lastSavedAt, setLastSavedAt] = React.useState<string | null>(null);
  const [selectedAlertId, setSelectedAlertId] = React.useState<string>(
    alerts[0]?.id ?? "",
  );
  const [previewVersion, setPreviewVersion] = React.useState(0);

  const baseline = model.notificationSettings ?? DEFAULT_NOTIFICATION_SETTINGS;
  const currentTheme: ThemeChoice =
    theme === "dark" || theme === "system" || theme === "light" ? theme : "light";
  const isDirty = settingsSignature(notificationSettings) !== savedSnapshot;
  const enabledCategories = CATEGORY_ORDER.filter((category) =>
    notificationSettings.enabledCategories.includes(category),
  );
  const emailIsValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
    notificationSettings.companyEmail.trim(),
  );

  const fallbackAlert = React.useMemo<Alert>(
    () => ({
      id: "settings-preview-signal",
      projectId: model.allProjects[0]?.id ?? "",
      severity: notificationSettings.minimumSeverity,
      category: notificationSettings.enabledCategories[0] ?? "operational",
      title: "Example signal for the delivery preview",
      description:
        "This synthetic signal exists only to render the notification preview. No alert or email was generated.",
      detectedAt: model.asOf,
      owner: "Ananya Rao",
      metric: "Example metric",
      threshold: "Example threshold",
      recommendedAction:
        "Review the project plan, confirm the next action and route the signal to the right owner.",
      status: "open",
      history: [],
    }),
    [
      model.allProjects,
      model.asOf,
      notificationSettings.minimumSeverity,
      notificationSettings.enabledCategories,
    ],
  );

  const selectedAlert = React.useMemo(
    () => alerts.find((alert) => alert.id === selectedAlertId) ?? alerts[0] ?? fallbackAlert,
    [alerts, selectedAlertId, fallbackAlert],
  );

  const preview = React.useMemo(() => {
    // previewVersion lets the explicit "Rebuild" action create a fresh preview.
    void previewVersion;
    return buildEmailPreview(selectedAlert);
  }, [buildEmailPreview, selectedAlert, previewVersion]);

  const activeFilters = React.useMemo(() => {
    const entries: { label: string; value: string }[] = [];

    if (filters.projectId !== "all") {
      const project = model.allProjects.find((candidate) => candidate.id === filters.projectId);
      entries.push({
        label: "Project",
        value: project ? `${project.code} · ${project.name}` : filters.projectId,
      });
    }
    if (filters.designation !== "all") {
      entries.push({ label: "Designation", value: filters.designation });
    }
    if (filters.managerId !== "all") {
      const manager = model.managers.find(
        (candidate) => candidate.employeeId === filters.managerId,
      );
      entries.push({
        label: "Manager",
        value: manager ? `${manager.name} · ${manager.role}` : filters.managerId,
      });
    }
    if (filters.employmentType !== "all") {
      entries.push({ label: "Employment", value: filters.employmentType });
    }
    if (filters.dateRange !== "all") {
      entries.push({
        label: "Date range",
        value:
          DATE_RANGE_OPTIONS.find((option) => option.value === filters.dateRange)?.label ??
          filters.dateRange,
      });
    }
    if (filters.search.trim()) {
      entries.push({ label: "Search", value: filters.search.trim() });
    }

    return entries;
  }, [filters, model.allProjects, model.managers]);

  const settingsRows = React.useMemo(
    () => [
      { setting: "Company email", value: notificationSettings.companyEmail },
      {
        setting: "Minimum severity",
        value: SEVERITY_LABELS[notificationSettings.minimumSeverity],
      },
      {
        setting: "Frequency",
        value: FREQUENCY_LABELS[notificationSettings.frequency],
      },
      {
        setting: "Escalation after minutes",
        value: notificationSettings.escalationAfterMinutes,
      },
      {
        setting: "Escalation recipients",
        value: notificationSettings.escalationRecipients,
      },
      {
        setting: "Include project details",
        value: notificationSettings.includeProjectDetails ? "Yes" : "No",
      },
      {
        setting: "Send high-severity immediately",
        value: notificationSettings.sendCriticalImmediately ? "Yes" : "No",
      },
      {
        setting: "Quiet hours enabled",
        value: notificationSettings.quietHoursEnabled ? "Yes" : "No",
      },
      {
        setting: "Quiet hours start",
        value: notificationSettings.quietHoursStart,
      },
      {
        setting: "Quiet hours end",
        value: notificationSettings.quietHoursEnd,
      },
      {
        setting: "Enabled categories",
        value: enabledCategories.map((category) => ALERT_CATEGORY_LABELS[category]).join("; ") || "None",
      },
    ],
    [enabledCategories, notificationSettings],
  );

  const datasetRows = React.useMemo(
    () =>
      model.projects.map((project) => {
        const metric = model.metrics.find((candidate) => candidate.projectId === project.id);
        const plan = model.plans.find((candidate) => candidate.projectId === project.id);
        const headcount = model.employees.filter(
          (employee) => employee.currentProjectId === project.id,
        ).length;
        return {
          code: project.code,
          project: project.name,
          client: project.client,
          business_unit: project.businessUnit,
          employees: headcount,
          fte_headcount: metric?.fteHeadcount ?? 0,
          contract_headcount: metric?.contractHeadcount ?? 0,
          rag: metric?.rag ?? "",
          planned_progress: metric ? formatPercent(metric.plannedProgress, 1) : "",
          actual_progress: metric ? formatPercent(metric.actualProgress, 1) : "",
          delay_days: metric?.delayDays ?? 0,
          required_fte: plan?.requiredFte ?? 0,
          allocated_fte: plan?.allocatedFte ?? 0,
          capacity_gap: plan?.capacityGap ?? 0,
          recommendation: plan?.recommendation ?? "",
        };
      }),
    [model.projects, model.metrics, model.plans, model.employees],
  );

  const assumptionRows = [
    {
      label: "Working hours per day",
      value: `${model.assumptions.hoursPerDay}h`,
      description: "Productive hours assumed for each full-time equivalent on a working day.",
    },
    {
      label: "Target utilisation",
      value: formatPercent(model.assumptions.targetUtilization, 0),
      description: "Share of paid hours expected to be productive before capacity is treated as covered.",
    },
    {
      label: "Contract FTE weighting",
      value: `${model.assumptions.contractFteFactor.toFixed(2)} FTE`,
      description: "Capacity credit given to each contract colleague in weighted FTE calculations.",
    },
    {
      label: "Add threshold",
      value: `+${model.assumptions.addThreshold.toFixed(1)} FTE`,
      description: "Net capacity gap above which an add-capacity recommendation is raised.",
    },
    {
      label: "Reduce threshold",
      value: `${model.assumptions.reduceThreshold.toFixed(1)} FTE`,
      description: "Surplus above which a redeploy-or-release recommendation is raised.",
    },
    {
      label: "AHT tolerance",
      value: `±${formatPercent(model.assumptions.ahtTolerance, 0)}`,
      description: "Allowed variance between actual and planned handle time before a signal is raised.",
    },
  ];

  const handleToggleCategory = (category: AlertCategory, checked: boolean) => {
    const next = checked
      ? [...new Set([...notificationSettings.enabledCategories, category])]
      : notificationSettings.enabledCategories.filter((candidate) => candidate !== category);
    updateNotificationSettings({ enabledCategories: next });
  };

  const handleSave = async () => {
    if (!emailIsValid) {
      toast.error("Check the company email", {
        description: "Enter a valid address before saving notification settings.",
      });
      return;
    }
    if (enabledCategories.length === 0) {
      toast.error("Enable at least one category", {
        description: "No email could qualify while every signal category is switched off.",
      });
      return;
    }
    if (!isDirty) {
      toast.info("Nothing to save", {
        description: "These notification settings already match the last saved state.",
      });
      return;
    }
    try {
      await saveNotificationSettings(notificationSettings);
      setSavedSnapshot(settingsSignature(notificationSettings));
      setLastSavedAt(new Date().toISOString());
      toast.success("Notification preferences saved", {
        description: "Settings were saved to the database.",
      });
    } catch (err: unknown) {
      toast.error("Save failed", { description: err instanceof Error ? err.message : "Could not save settings." });
    }
  };

  const handleDiscard = () => {
    if (!isDirty) {
      toast.info("Nothing to discard", {
        description: "The notification settings are already at the last saved state.",
      });
      return;
    }
    const previous = JSON.parse(savedSnapshot) as NotificationSettings;
    updateNotificationSettings(previous);
    toast.info("Unsaved changes discarded", {
      description: "The notification settings were restored to the last explicitly saved state.",
    });
  };

  const handleResetNotifications = async () => {
    updateNotificationSettings(baseline);
    try {
      await saveNotificationSettings(baseline);
      setSavedSnapshot(settingsSignature(baseline));
      setLastSavedAt(null);
      toast.success("Notification settings reset", { description: "The baseline settings were restored and saved." });
    } catch (err: unknown) {
      toast.error("Reset failed", { description: err instanceof Error ? err.message : "Could not reset settings." });
    }
  };

  const handleEnableAll = () => {
    updateNotificationSettings({ enabledCategories: CATEGORY_ORDER });
  };

  const handleClearAll = () => {
    updateNotificationSettings({ enabledCategories: [] });
  };

  const handleExportJson = () => {
    downloadFile(
      "han-digital-notification-settings.json",
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          source: "HAN DIGITAL Operations Command · demo snapshot",
          demoOnly: true,
          settings: notificationSettings,
        },
        null,
        2,
      ),
      "application/json;charset=utf-8",
    );
    toast.success("Settings JSON ready", {
      description: "The current notification settings were exported locally.",
    });
  };

  const handleExportDataset = () => {
    downloadFile(
      "han-digital-demo-dataset.json",
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          source: "HAN DIGITAL Operations Command · demo snapshot",
          demoOnly: true,
          asOf: model.asOf,
          filters: model.filters,
          summary: model.summary,
          assumptions: model.assumptions,
          notificationSettings,
          projects: model.projects,
          employees: model.employees,
          metrics: model.metrics,
          plans: model.plans,
        },
        null,
        2,
      ),
      "application/json;charset=utf-8",
    );
    toast.success("Demo dataset exported", {
      description: `${model.projects.length} projects, ${model.employees.length} people and ${model.metrics.length} metric rows were written to JSON.`,
    });
  };

  const handleResetScope = () => {
    resetFilters();
    toast.success("Scope reset", {
      description: "Every KPI and table is back to the full demo programme.",
    });
  };

  const handleRefreshSnapshot = () => {
    router.refresh();
    toast.info("Snapshot refreshed", {
      description: `The demo snapshot is static (as of ${formatDateTime(model.asOf)}). Refreshing re-renders the route but does not fetch live data.`,
    });
  };

  const handleRebuildPreview = () => {
    setPreviewVersion((current) => current + 1);
    toast.info("Preview rebuilt", {
      description: "The email card was regenerated from the current settings. Nothing was sent.",
    });
  };

  const currentThemeLabel =
    THEME_OPTIONS.find((option) => option.value === currentTheme)?.label ?? "Light";

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Workspace preferences · demo configuration"
        title="Settings"
        description="Shape how this workspace looks, how signals would be routed and which operating assumptions drive the demo. Everything is local to this session — no live mailbox, credentials or backend configuration is connected."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={handleResetNotifications}>
              <RotateCcw className="size-3.5" /> Reset notifications
            </Button>
            <Button variant="outline" size="sm" onClick={handleExportJson}>
              <Download className="size-3.5" /> Export JSON
            </Button>
            <ExportButton
              filename="han-digital-notification-settings.xlsx"
              rows={settingsRows}
              label="Export Excel"
            />
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-border/60 bg-card/55 px-3.5 py-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5">
            <Dot tone="warning" />
            <span className="font-semibold">Demo workspace</span>
            <span className="text-muted-foreground">local snapshot only</span>
          </span>
          <span className="hidden items-center gap-1.5 text-muted-foreground sm:inline-flex">
            <Clock className="size-3" /> Snapshot {formatDateTime(model.asOf)}
          </span>
          <span className="hidden items-center gap-1.5 text-muted-foreground md:inline-flex">
            <ShieldCheck className="size-3" /> No emails sent · no credentials stored
          </span>
          <span
            className={cn(
              "ml-auto inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold",
              isDirty
                ? "border-warning/40 bg-warning/10 text-foreground"
                : "border-success/30 bg-success/8 text-success",
            )}
          >
            <Dot tone={isDirty ? "warning" : "success"} />
            {isDirty ? "Unsaved changes" : "Saved for this session"}
          </span>
        </div>
      </PageHeader>

      <Panel className="p-4 sm:p-5" aria-busy={!mounted}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span className="neu-inset grid size-8 shrink-0 place-items-center rounded-lg text-primary">
              <Palette className="size-4" />
            </span>
            <SectionHeading
              title="Appearance"
              description="Choose how the command centre renders on this device. The preference applies instantly."
            />
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-card px-2.5 py-1 text-[10.5px] text-muted-foreground">
            <Dot tone="primary" />
            {mounted
              ? `Resolved ${resolvedTheme === "dark" ? "dark" : "light"}`
              : "Resolving theme…"}
          </span>
        </div>

        <RadioGroup
          value={currentTheme}
          onValueChange={(value) => {
            if (value === "light" || value === "dark" || value === "system") {
              setTheme(value);
            }
          }}
          aria-label="Theme preference"
          className="mt-4 grid gap-2 sm:grid-cols-3"
        >
          {THEME_OPTIONS.map((option) => (
            <ThemeCard
              key={option.value}
              option={option}
              active={mounted && currentTheme === option.value}
              mounted={mounted}
            />
          ))}
        </RadioGroup>

        <p className="mt-3 text-[10px] leading-relaxed text-muted-foreground">
          {mounted
            ? `Active preference: ${currentThemeLabel}. The resolved appearance is ${
                resolvedTheme === "dark" ? "dark" : "light"
              }.`
            : "Reading the saved theme preference…"}{" "}
          The default is light; “System” follows your operating-system appearance. Theme
          preference is stored by next-themes in this browser and does not touch the demo dataset.
        </p>
      </Panel>

      <Panel className="overflow-hidden">
        <div className="border-b border-border/60 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <span className="neu-inset grid size-8 shrink-0 place-items-center rounded-lg text-primary">
                <BellRing className="size-4" />
              </span>
              <SectionHeading
                title="Signal & email notifications"
                description="Define which demo signals would be emailed, to whom, and how quickly. Previews are generated locally and nothing is transmitted."
              />
            </div>
            <span className="rounded-full border border-border/70 bg-card px-2.5 py-1 text-[10px] font-semibold text-muted-foreground">
              {enabledCategories.length} of {CATEGORY_ORDER.length} categories
            </span>
          </div>
        </div>

        <div className="grid lg:grid-cols-[minmax(0,1.12fr)_minmax(0,0.88fr)]">
          <div className="min-w-0 space-y-5 p-4 sm:p-5">
            <div className="flex items-start gap-2 rounded-xl border border-info/30 bg-info/8 p-3">
              <Info className="mt-0.5 size-3.5 shrink-0 text-info" />
              <div>
                <p className="text-[11px] font-semibold">Preview only — no email is sent</p>
                <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                  This demo builds messages locally from the selected signal. No SMTP
                  credentials, mail-provider keys or recipient lists are stored or transmitted.
                </p>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <SettingsField
                id="company-email"
                label="Company email"
                className="sm:col-span-2"
                hint={
                  emailIsValid
                    ? "Used only to render the local preview; this address is never contacted."
                    : "Enter a valid email address so the preview and saved state are meaningful."
                }
              >
                <Input
                  id="company-email"
                  type="email"
                  autoComplete="email"
                  value={notificationSettings.companyEmail}
                  onChange={(event) =>
                    updateNotificationSettings({ companyEmail: event.target.value })
                  }
                  aria-invalid={!emailIsValid}
                  aria-describedby="company-email-hint"
                  className="bg-card/60"
                />
              </SettingsField>

              <SettingsField
                id="minimum-severity"
                label="Minimum severity"
                hint={
                  SEVERITY_OPTIONS.find(
                    (option) => option.value === notificationSettings.minimumSeverity,
                  )?.description
                }
              >
                <Select
                  value={notificationSettings.minimumSeverity}
                  onValueChange={(value) =>
                    updateNotificationSettings({
                      minimumSeverity: (value as Severity | null) ?? "high",
                    })
                  }
                >
                  <SelectTrigger
                    id="minimum-severity"
                    aria-label="Minimum email severity"
                    className="w-full bg-card/60"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent align="start" alignItemWithTrigger={false}>
                    {SEVERITY_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </SettingsField>

              <SettingsField
                id="frequency"
                label="Frequency"
                hint={
                  FREQUENCY_OPTIONS.find(
                    (option) => option.value === notificationSettings.frequency,
                  )?.description
                }
              >
                <Select
                  value={notificationSettings.frequency}
                  onValueChange={(value) =>
                    updateNotificationSettings({
                      frequency: (value as NotificationFrequency | null) ?? "immediate",
                    })
                  }
                >
                  <SelectTrigger
                    id="frequency"
                    aria-label="Notification frequency"
                    className="w-full bg-card/60"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent align="start" alignItemWithTrigger={false}>
                    {FREQUENCY_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </SettingsField>

              <SettingsField
                id="escalation-minutes"
                label="Escalate after"
                hint="Minutes before an unacknowledged signal escalates to the recipients below."
              >
                <MinutesInput
                  id="escalation-minutes"
                  value={notificationSettings.escalationAfterMinutes}
                  onChange={(minutes) =>
                    updateNotificationSettings({ escalationAfterMinutes: minutes })
                  }
                />
              </SettingsField>

              <SettingsField
                id="escalation-recipients"
                label="Escalation recipients"
                className="sm:col-span-2"
                hint="Comma-separated demo addresses. Nothing is sent and no list is persisted."
              >
                <Textarea
                  id="escalation-recipients"
                  value={notificationSettings.escalationRecipients}
                  onChange={(event) =>
                    updateNotificationSettings({ escalationRecipients: event.target.value })
                  }
                  rows={2}
                  placeholder="ops-lead@handigital.tech, delivery-head@handigital.tech"
                  aria-describedby="escalation-recipients-hint"
                  className="min-h-[58px] bg-card/60 text-xs"
                />
              </SettingsField>
            </div>

            <Separator />

            <div className="space-y-2">
              <ToggleRow
                id="include-project-details"
                label="Include project details"
                description="Append AHT, production and ETA rows to the rendered email preview."
                checked={notificationSettings.includeProjectDetails}
                onCheckedChange={(checked) =>
                  updateNotificationSettings({ includeProjectDetails: checked })
                }
              />
              <ToggleRow
                id="send-critical-immediately"
                label="Send high-severity immediately"
                description="High-severity signals bypass digest batching and quiet hours when this is on."
                checked={notificationSettings.sendCriticalImmediately}
                onCheckedChange={(checked) =>
                  updateNotificationSettings({ sendCriticalImmediately: checked })
                }
                badge={
                  <span className="rounded-full border border-danger/25 bg-danger/8 px-1.5 py-0.5 text-[8.5px] font-semibold tracking-wide text-danger uppercase">
                    High-severity path
                  </span>
                }
              />
            </div>

            <Separator />

            <div>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="font-heading text-[12.5px] font-semibold">Quiet hours</h3>
                  <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                    Suppress non-critical emails during the configured window.
                  </p>
                </div>
                <Switch
                  id="quiet-hours-enabled"
                  checked={notificationSettings.quietHoursEnabled}
                  onCheckedChange={(checked) =>
                    updateNotificationSettings({ quietHoursEnabled: checked })
                  }
                  aria-label="Enable quiet hours"
                />
              </div>

              <div className="mt-2.5 grid grid-cols-2 gap-2 sm:max-w-sm">
                <SettingsField id="quiet-start" label="Start">
                  <Input
                    id="quiet-start"
                    type="time"
                    value={notificationSettings.quietHoursStart}
                    onChange={(event) =>
                      updateNotificationSettings({ quietHoursStart: event.target.value })
                    }
                    disabled={!notificationSettings.quietHoursEnabled}
                    className="bg-card/60 disabled:opacity-50"
                  />
                </SettingsField>
                <SettingsField id="quiet-end" label="End">
                  <Input
                    id="quiet-end"
                    type="time"
                    value={notificationSettings.quietHoursEnd}
                    onChange={(event) =>
                      updateNotificationSettings({ quietHoursEnd: event.target.value })
                    }
                    disabled={!notificationSettings.quietHoursEnabled}
                    className="bg-card/60 disabled:opacity-50"
                  />
                </SettingsField>
              </div>

              <p className="mt-1.5 text-[10px] leading-relaxed text-muted-foreground">
                {notificationSettings.quietHoursEnabled
                  ? `Quiet from ${notificationSettings.quietHoursStart} to ${notificationSettings.quietHoursEnd}.`
                  : "Quiet hours are currently off."}{" "}
                {notificationSettings.sendCriticalImmediately
                  ? "High-severity signals can still bypass the quiet window."
                  : "High-severity signals follow the same quiet window while the bypass is off."}
              </p>
            </div>

            <Separator />

            <div>
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h3 className="font-heading text-[12.5px] font-semibold">Signal categories</h3>
                  <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                    Choose which alert types are eligible for the email preview.
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={handleEnableAll}
                    disabled={enabledCategories.length === CATEGORY_ORDER.length}
                    className="text-muted-foreground"
                  >
                    <Check className="size-3" /> Enable all
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={handleClearAll}
                    disabled={enabledCategories.length === 0}
                    className="text-muted-foreground"
                  >
                    <Undo2 className="size-3" /> Clear
                  </Button>
                </div>
              </div>

              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {CATEGORY_ORDER.map((category) => {
                  const enabled = notificationSettings.enabledCategories.includes(category);
                  const descriptionId = `category-${category}-description`;
                  return (
                    <label
                      key={category}
                      htmlFor={`category-${category}`}
                      className={cn(
                        "flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition-colors",
                        enabled
                          ? "border-primary/30 bg-primary/5"
                          : "border-border/60 bg-card/40 hover:border-primary/20 hover:bg-muted/30",
                      )}
                    >
                      <Checkbox
                        id={`category-${category}`}
                        checked={enabled}
                        onCheckedChange={(checked) => handleToggleCategory(category, checked)}
                        aria-describedby={descriptionId}
                        className="mt-0.5"
                      />
                      <span className="min-w-0">
                        <span className="block text-[11px] font-semibold">
                          {ALERT_CATEGORY_LABELS[category]}
                        </span>
                        <span
                          id={descriptionId}
                          className="mt-0.5 block text-[10px] leading-relaxed text-muted-foreground"
                        >
                          {CATEGORY_DESCRIPTIONS[category]}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>

              {enabledCategories.length === 0 ? (
                <p className="mt-2 flex items-center gap-1.5 text-[10px] font-medium text-warning">
                  <CircleAlert className="size-3.5" /> Enable at least one category before saving.
                </p>
              ) : null}
            </div>

            <div
              className={cn(
                "rounded-xl border p-3",
                isDirty
                  ? "border-warning/35 bg-warning/8"
                  : "border-success/25 bg-success/6",
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-start gap-2">
                  {isDirty ? (
                    <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-warning" />
                  ) : (
                    <Check className="mt-0.5 size-3.5 shrink-0 text-success" />
                  )}
                  <div>
                    <p className="text-[11px] font-semibold">
                      {isDirty
                        ? "Unsaved changes"
                        : "Notification settings saved for this session"}
                    </p>
                    <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                      {isDirty
                        ? "Edits apply live; save to mark this configuration as reviewed."
                        : lastSavedAt
                          ? `Explicitly saved ${formatDateTime(lastSavedAt)}. Reloading restores the demo baseline.`
                          : "Baseline loaded from the demo snapshot. Reloading restores it."}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleDiscard}
                    disabled={!isDirty}
                  >
                    <Undo2 className="size-3.5" /> Discard
                  </Button>
                  <Button size="sm" onClick={handleSave}>
                    <Save className="size-3.5" /> Save notifications
                  </Button>
                </div>
              </div>
            </div>
          </div>

          <div className="min-w-0 border-t border-border/60 bg-muted/15 p-4 sm:p-5 lg:border-t-0 lg:border-l">
            <NotificationPreview
              settings={notificationSettings}
              preview={preview}
              alerts={alerts}
              alertId={selectedAlert.id}
              onSelectAlert={setSelectedAlertId}
              onRebuild={handleRebuildPreview}
              enabledCategories={enabledCategories}
            />
          </div>
        </div>
      </Panel>

      <div className="grid gap-3 xl:grid-cols-12">
        <Panel className="p-4 sm:p-5 xl:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <span className="neu-inset grid size-8 shrink-0 place-items-center rounded-lg text-primary">
                <Gauge className="size-4" />
              </span>
              <SectionHeading
                title="Operating thresholds"
                description="Read-only assumptions behind capacity, utilisation and AHT calculations."
              />
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-muted/40 px-2 py-1 text-[10px] font-semibold text-muted-foreground">
              <Lock className="size-3" /> Read-only
            </span>
          </div>

          <dl className="mt-4 grid gap-2 sm:grid-cols-2">
            {assumptionRows.map((row) => (
              <div
                key={row.label}
                className="flex items-start justify-between gap-3 rounded-xl border border-border/60 bg-muted/20 p-3"
              >
                <div className="min-w-0">
                  <dt className="text-[11px] font-semibold">{row.label}</dt>
                  <dd className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                    {row.description}
                  </dd>
                </div>
                <span className="metric-numeral shrink-0 text-[12px] font-semibold">
                  {row.value}
                </span>
              </div>
            ))}
          </dl>

          <div className="mt-3 rounded-xl border border-border/60 bg-card/50 p-3">
            <p className="text-[9px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
              Capacity formula
            </p>
            <p className="mt-1 text-[10.5px] leading-relaxed text-muted-foreground">
              Required FTE = remaining units × actual AHT ÷ (working days to ETA ×{" "}
              {model.assumptions.hoursPerDay}h ×{" "}
              {formatPercent(model.assumptions.targetUtilization, 0)} target utilisation).
              Contract colleagues are credited at{" "}
              {model.assumptions.contractFteFactor.toFixed(2)} FTE each.
            </p>
          </div>

          <div className="mt-3 flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/8 p-3">
            <Info className="mt-0.5 size-3.5 shrink-0 text-warning" />
            <div>
              <p className="text-[10.5px] font-semibold">
                Changing thresholds needs backend configuration
              </p>
              <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                These values are fixed for the demo so every KPI stays explainable. A live
                deployment would need an audited model configuration and a recalculation pipeline;
                this page does not fake that persistence.
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <Link
                  href="/capacity"
                  className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-primary hover:underline"
                >
                  Capacity planner <ArrowUpRight className="size-3" />
                </Link>
                <Link
                  href="/productivity"
                  className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-primary hover:underline"
                >
                  Productivity drivers <ArrowUpRight className="size-3" />
                </Link>
              </div>
            </div>
          </div>
        </Panel>

        <Panel className="p-4 sm:p-5 xl:col-span-5">
          <div className="flex items-start gap-2.5">
            <span className="neu-inset grid size-8 shrink-0 place-items-center rounded-lg text-primary">
              <Database className="size-4" />
            </span>
            <SectionHeading
              title="Data & demo controls"
              description="Reset the shared scope, refresh the route, or export the dataset behind this snapshot."
            />
          </div>

          <div className="mt-4 rounded-xl border border-border/60 bg-muted/20 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Filter className="size-3.5 text-muted-foreground" />
                <p className="text-[11px] font-semibold">Current scope</p>
              </div>
              <span className="text-[10px] text-muted-foreground">
                {activeFilters.length === 0
                  ? "Full programme"
                  : `${activeFilters.length} active filter${activeFilters.length === 1 ? "" : "s"}`}
              </span>
            </div>

            {activeFilters.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1">
                {activeFilters.map((entry) => (
                  <span
                    key={`${entry.label}-${entry.value}`}
                    className="max-w-full rounded-full border border-border/70 bg-card px-2 py-0.5 text-[9.5px]"
                  >
                    <span className="text-muted-foreground">{entry.label}:</span>{" "}
                    <span className="font-medium break-words">{entry.value}</span>
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
                No top-bar filters are applied. Every KPI and table uses the full demo programme.
              </p>
            )}

            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={handleResetScope}
                disabled={activeFilters.length === 0}
              >
                <RotateCcw className="size-3.5" /> Reset scope
              </Button>
              <Button variant="outline" size="sm" onClick={handleRefreshSnapshot}>
                <RefreshCw className="size-3.5" /> Refresh snapshot
              </Button>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            <Button variant="outline" size="sm" onClick={handleExportDataset}>
              <Download className="size-3.5" /> Export dataset JSON
            </Button>
            <ExportButton
              filename="han-digital-demo-summary.xlsx"
              rows={datasetRows}
              label="Export summary CSV"
            />
          </div>

          <div className="mt-3 rounded-xl border border-warning/30 bg-warning/8 p-3">
            <div className="flex items-start gap-2">
              <Info className="mt-0.5 size-3.5 shrink-0 text-warning" />
              <div>
                <p className="text-[10.5px] font-semibold">Demo data, not live operations</p>
                <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                  Projects, people, metrics and plans are generated deterministically from a local
                  typed snapshot dated {formatDateTime(model.asOf)}. A live integration would
                  replace the mock service with API calls; notification delivery would then need a
                  provider, credentials and server-side persistence.
                </p>
              </div>
            </div>
          </div>

          <ul className="mt-3 space-y-1.5 text-[10px] leading-relaxed text-muted-foreground">
            <li className="flex gap-1.5">
              <Check className="mt-0.5 size-3 shrink-0 text-success" />
              Theme preference: browser storage via next-themes.
            </li>
            <li className="flex gap-1.5">
              <Check className="mt-0.5 size-3 shrink-0 text-success" />
              Notification settings: in-memory for this session; reload restores the demo baseline.
            </li>
            <li className="flex gap-1.5">
              <Check className="mt-0.5 size-3 shrink-0 text-success" />
              Operating thresholds: fixed demo constants; not editable here.
            </li>
            <li className="flex gap-1.5">
              <Check className="mt-0.5 size-3 shrink-0 text-success" />
              Exports: generated entirely in your browser.
            </li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}
