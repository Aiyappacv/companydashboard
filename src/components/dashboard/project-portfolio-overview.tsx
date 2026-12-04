"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, Clock3, FilterX, Layers3, PauseCircle, PlayCircle, Rocket, ShieldAlert } from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ProjectStageDonut, type StageDistributionData } from "@/components/charts/project-stage-donut";

export type AnalyticsFilters = {
  client?: string;
  stage?: string;
  status?: string;
  vendor?: string;
  manager?: string;
  workType?: string;
  search?: string;
  health?: string;
};

type Kpi = { key: string; label: string; value: number; filter: AnalyticsFilters };
type OverviewData = {
  totalProjects: number;
  kpis: Kpi[];
  definitions?: { notes?: string[] };
};
type PivotData = {
  rowField: string;
  columnField: string;
  rows: string[];
  columns: string[];
  cells: Record<string, Record<string, number>>;
  rowTotals: Record<string, number>;
  columnTotals: Record<string, number>;
  grandTotal: number;
};

const KPI_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  total: Layers3,
  rfi_rfp: Clock3,
  pilot: Rocket,
  production: PlayCircle,
  completed: CheckCircle2,
  on_hold: PauseCircle,
  delayed_at_risk: ShieldAlert,
  not_started: AlertTriangle,
};

const KPI_TONES: Record<string, string> = {
  total: "text-primary bg-primary/10 border-primary/15",
  rfi_rfp: "text-info bg-info/10 border-info/15",
  pilot: "text-accent bg-accent/10 border-accent/15",
  production: "text-success bg-success/10 border-success/15",
  completed: "text-success bg-success/10 border-success/15",
  on_hold: "text-warning bg-warning/10 border-warning/15",
  delayed_at_risk: "text-danger bg-danger/10 border-danger/15",
  not_started: "text-muted-foreground bg-muted/60 border-border/60",
};

function qs(filters: AnalyticsFilters): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) {
    if (v) p.set(k, v);
  }
  const s = p.toString();
  return s ? `?${s}` : "";
}

export function ProjectPortfolioOverview({
  filters,
  onFiltersChange,
  onDrilldown,
  activeLabel,
  refreshKey,
  options,
}: {
  filters: AnalyticsFilters;
  onFiltersChange: (next: AnalyticsFilters) => void;
  onDrilldown: (filter: AnalyticsFilters, label: string) => void;
  activeLabel: string | null;
  refreshKey: number;
  options: { clients: string[]; stages: string[]; statuses: string[]; vendors: string[]; managers: string[]; workTypes: string[] };
}) {
  const [overview, setOverview] = React.useState<OverviewData | null>(null);
  const [pivot, setPivot] = React.useState<PivotData | null>(null);
  const [stageDist, setStageDist] = React.useState<StageDistributionData | null>(null);
  const [rowField, setRowField] = React.useState("stage");
  const [colField, setColField] = React.useState("status");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        const params = qs(filters);
        const pivotParams = new URLSearchParams(params.startsWith("?") ? params.slice(1) : "");
        pivotParams.set("rowField", rowField);
        pivotParams.set("columnField", colField);
        const [o, p, d] = await Promise.all([
          apiFetch<{ data: OverviewData }>(`/projects/analytics/overview${params}`),
          apiFetch<{ data: PivotData }>(`/projects/analytics/pivot?${pivotParams.toString()}`),
          apiFetch<{ data: StageDistributionData }>(`/projects/analytics/stage-distribution${params}`),
        ]);
        if (!active) return;
        setOverview(o.data);
        setPivot(p.data);
        setStageDist(d.data);
      } catch (err: unknown) {
        if (active) setError(err instanceof Error ? err.message : "Could not load analytics");
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => { active = false; };
  }, [filters, rowField, colField, refreshKey]);

  const hasFilters = Object.values(filters).some(Boolean);

  return (
    <section className="neu-panel rounded-2xl p-3.5 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="eyebrow mb-1">Portfolio overview</p>
          <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">Project Portfolio Overview</h2>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Live KPIs and pivot from PostgreSQL project records. {hasFilters ? "Showing filtered totals." : "Showing full portfolio totals."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {activeLabel ? (
            <span className="inline-flex items-center rounded-full border border-primary/20 bg-primary/8 px-2.5 py-1 text-[10px] font-medium text-primary">
              Active filter: {activeLabel}
            </span>
          ) : null}
          {hasFilters || activeLabel ? (
            <Button variant="ghost" size="xs" onClick={() => { onFiltersChange({}); onDrilldown({}, ""); }}>
              <FilterX className="size-3" /> Reset all
            </Button>
          ) : null}
        </div>
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
        {([
          ["client", "Client", options.clients],
          ["stage", "Project Current Stage", options.stages],
          ["status", "Project Status", options.statuses],
          ["vendor", "InHouse/Vendor", options.vendors],
          ["manager", "HD Manager", options.managers],
          ["workType", "Work Type", options.workTypes],
        ] as [keyof AnalyticsFilters, string, string[]][]).map(([key, label, vals]) => {
          const k = key;
          return (
            <label key={String(key)} className="space-y-1 text-[10px]">
              <span className="text-muted-foreground">{label}</span>
              <Select value={(filters[k] as string) || "all"} onValueChange={(v) => onFiltersChange({ ...filters, [k]: !v || v === "all" ? undefined : v })}>
                <SelectTrigger size="sm" className="h-8 w-full text-[11px]"><SelectValue placeholder={`All ${label}`} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  {(vals as string[]).map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}
                </SelectContent>
              </Select>
            </label>
          );
        })}
      </div>

      {error ? <p className="mt-3 text-[11px] text-danger">{error}</p> : null}

      <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-8">
        {(overview?.kpis ?? Array.from({ length: 8 }).map((_, i) => ({ key: String(i), label: "Loading", value: 0, filter: {} }))).map((kpi) => {
          const Icon = KPI_ICONS[kpi.key] ?? Layers3;
          const tone = KPI_TONES[kpi.key] ?? KPI_TONES.total;
          const active = activeLabel === kpi.label;
          return (
            <button
              key={kpi.key}
              type="button"
              onClick={() => onDrilldown(kpi.filter, kpi.label)}
              className={cn(
                "rounded-xl border p-3 text-left transition-all hover:-translate-y-0.5 hover:shadow-sm",
                active ? "border-primary/35 bg-primary/6 ring-1 ring-primary/20" : "border-border/60 bg-card/55 hover:border-primary/20",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={cn("grid size-7 place-items-center rounded-lg border", tone)}>
                  <Icon className="size-3.5" />
                </span>
                <span className="font-heading text-lg font-semibold metric-numeral">{loading ? "—" : kpi.value}</span>
              </div>
              <div className="mt-2 text-[11px] font-medium text-foreground">{kpi.label}</div>
              <div className="text-[9.5px] text-muted-foreground">Click to drill down</div>
            </button>
          );
        })}
      </div>

      <div className="mt-4 grid gap-3 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="rounded-xl border border-border/60 bg-card/40 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-heading text-[12px] font-semibold">Project Stage Pivot</h3>
              <p className="text-[10px] text-muted-foreground">Count of unique projects by selected dimensions.</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Select value={rowField} onValueChange={(v) => setRowField(v || "stage")}>
                <SelectTrigger size="sm" className="h-7 w-[140px] text-[10px]"><SelectValue placeholder="Rows" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="stage">Rows: Stage</SelectItem>
                  <SelectItem value="client">Rows: Client</SelectItem>
                  <SelectItem value="vendor">Rows: Vendor</SelectItem>
                  <SelectItem value="manager">Rows: HD Manager</SelectItem>
                  <SelectItem value="workType">Rows: Work Type</SelectItem>
                </SelectContent>
              </Select>
              <Select value={colField} onValueChange={(v) => setColField(v || "status")}>
                <SelectTrigger size="sm" className="h-7 w-[150px] text-[10px]"><SelectValue placeholder="Columns" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="status">Cols: Status</SelectItem>
                  <SelectItem value="stage">Cols: Stage</SelectItem>
                  <SelectItem value="client">Cols: Client</SelectItem>
                  <SelectItem value="vendor">Cols: Vendor</SelectItem>
                  <SelectItem value="manager">Cols: HD Manager</SelectItem>
                  <SelectItem value="workType">Cols: Work Type</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="mt-3 overflow-auto">
            <table className="w-full min-w-[520px] border-collapse text-[11px]">
              <thead>
                <tr>
                  <th className="sticky left-0 z-10 bg-card/95 px-2 py-1.5 text-left font-medium text-muted-foreground border-b border-border/60">{rowField}</th>
                  {(pivot?.columns ?? []).map((col) => (
                    <th key={col} className="px-2 py-1.5 text-right font-medium text-muted-foreground border-b border-border/60">{col}</th>
                  ))}
                  <th className="px-2 py-1.5 text-right font-semibold text-foreground border-b border-border/60">Total</th>
                </tr>
              </thead>
              <tbody>
                {(pivot?.rows ?? []).map((row) => (
                  <tr key={row} className="hover:bg-muted/20">
                    <td className="sticky left-0 z-10 bg-card/95 px-2 py-1.5 font-medium border-b border-border/40">{row}</td>
                    {(pivot?.columns ?? []).map((col) => {
                      const value = pivot?.cells[row]?.[col] ?? 0;
                      return (
                        <td key={col} className="px-2 py-1.5 text-right border-b border-border/40">
                          <button
                            type="button"
                            className={cn("rounded px-1.5 py-0.5 metric-numeral hover:bg-primary/10 hover:text-primary", value === 0 && "text-muted-foreground/60")}
                            onClick={() => onDrilldown({ ...filters, [rowField]: row, [colField]: col }, `${row} · ${col}`)}
                          >
                            {value}
                          </button>
                        </td>
                      );
                    })}
                    <td className="px-2 py-1.5 text-right border-b border-border/40">
                      <button type="button" className="rounded px-1.5 py-0.5 font-semibold metric-numeral hover:bg-primary/10 hover:text-primary" onClick={() => onDrilldown({ ...filters, [rowField]: row }, `${row}`)}>
                        {pivot?.rowTotals[row] ?? 0}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td className="sticky left-0 z-10 bg-card/95 px-2 py-1.5 font-semibold border-t border-border/60">Grand Total</td>
                  {(pivot?.columns ?? []).map((col) => (
                    <td key={col} className="px-2 py-1.5 text-right border-t border-border/60">
                      <button type="button" className="rounded px-1.5 py-0.5 font-semibold metric-numeral hover:bg-primary/10 hover:text-primary" onClick={() => onDrilldown({ ...filters, [colField]: col }, `${col}`)}>
                        {pivot?.columnTotals[col] ?? 0}
                      </button>
                    </td>
                  ))}
                  <td className="px-2 py-1.5 text-right border-t border-border/60">
                    <button type="button" className="rounded px-1.5 py-0.5 font-semibold metric-numeral hover:bg-primary/10 hover:text-primary" onClick={() => onDrilldown({ ...filters }, "All filtered projects")}>
                      {pivot?.grandTotal ?? 0}
                    </button>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        <div className="rounded-xl border border-border/60 bg-card/40 p-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-heading text-[12px] font-semibold">Project Stage Distribution</h3>
              <p className="text-[10px] text-muted-foreground">Live breakdown of projects across their current lifecycle stages.</p>
            </div>
            {filters.stage ? (
              <button
                type="button"
                className="text-[10px] font-medium text-primary hover:underline"
                onClick={() => {
                  const next = { ...filters };
                  delete next.stage;
                  const hasRemaining = Object.values(next).some(Boolean);
                  onDrilldown(next, hasRemaining ? "Filtered projects" : "");
                }}
              >
                Clear
              </button>
            ) : null}
          </div>
          <div className="mt-2">
            <ProjectStageDonut
              data={stageDist}
              loading={loading}
              selectedStage={filters.stage ?? null}
              onSelectStage={(stage) => {
                if (!stage) {
                  const next = { ...filters };
                  delete next.stage;
                  const hasRemaining = Object.values(next).some(Boolean);
                  onDrilldown(next, hasRemaining ? "Filtered projects" : "");
                  return;
                }
                onDrilldown({ ...filters, stage }, stage);
              }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
