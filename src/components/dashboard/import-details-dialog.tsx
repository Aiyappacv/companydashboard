"use client";

import * as React from "react";
import { Download, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { downloadXlsxWorkbook } from "@/lib/export/xlsx";
import { formatNumber } from "@/lib/utils/format";

type ImportCategory = "added" | "valid" | "skipped" | "conflicts";

type ImportDetailRow = {
  row?: number | string | null;
  empId?: string | null;
  name?: string | null;
  email?: string | null;
  currentProject?: string | null;
  manager?: string | null;
  status?: string | null;
  category?: ImportCategory | null;
  reason?: string | null;
};

type ImportDetailsData = {
  batchId?: string;
  fileName?: string | null;
  status?: string | null;
  totalRows?: number | null;
  validRows?: number | null;
  errorRows?: number | null;
  duplicateRows?: number | null;
  insertedRows?: number | null;
  updatedRows?: number | null;
  skippedRows?: number | null;
  createdAt?: string | null;
  committedAt?: string | null;
  counts?: Partial<Record<ImportCategory, number>> | null;
  rows?: ImportDetailRow[];
};

const DETAIL_HEADERS = ["Row", "EMP ID", "Name", "Email", "Project", "Manager", "Status/Reason"];

function toExportRows(rows: ImportDetailRow[]) {
  const text = (value: unknown) => (value == null ? "" : String(value));
  return rows.map((row) => ({
    Row: text(row.row),
    "EMP ID": text(row.empId),
    Name: text(row.name),
    Email: text(row.email),
    Project: text(row.currentProject),
    Manager: text(row.manager),
    "Status/Reason": text(row.reason || row.status),
  }));
}

function detailText(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  return String(value);
}

function currentStamp(): string {
  return new Date().toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function ImportDetailsDialog({
  open,
  onOpenChange,
  batchId,
  fallbackFileName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  batchId: string | null;
  fallbackFileName?: string | null;
}) {
  const [data, setData] = React.useState<ImportDetailsData | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [refreshing, setRefreshing] = React.useState(false);
  const [lastUpdated, setLastUpdated] = React.useState<string | null>(null);
  const [tab, setTab] = React.useState<ImportCategory | null>(null);

  const fetchDetails = React.useCallback(async (): Promise<ImportDetailsData> => {
    if (!batchId) throw new Error("No import batch selected");
    const res = await apiFetch<{ data: ImportDetailsData }>(
      `/imports/employees/${batchId}/details`,
      { cache: "no-store" },
    );
    return res.data;
  }, [batchId]);

  // Poll while the dialog is open so newly uploaded/committed batches appear live.
  React.useEffect(() => {
    if (!open || !batchId) return;
    let cancelled = false;

    const apply = async () => {
      try {
        const next = await fetchDetails();
        if (cancelled) return;
        setData(next);
        setError(null);
        setLastUpdated(currentStamp());
      } catch (err: unknown) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
      }
    };

    (async () => {
      try {
        const next = await fetchDetails();
        if (cancelled) return;
        setData(next);
        setError(null);
        setLastUpdated(currentStamp());
      } catch (err: unknown) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
      }
    })();

    const timer = window.setInterval(() => { void apply(); }, 4000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [open, batchId, fetchDetails]);

  const refresh = React.useCallback(async () => {
    if (!batchId) return;
    setRefreshing(true);
    try {
      const next = await fetchDetails();
      setData(next);
      setError(null);
      setLastUpdated(currentStamp());
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRefreshing(false);
    }
  }, [batchId, fetchDetails]);

  const rows = data?.rows ?? [];
  const loading = Boolean(batchId) && !data && !error;
  const committed = data?.status === "committed";
  const tabs: { key: ImportCategory; label: string }[] = committed
    ? [
        { key: "added", label: "Added" },
        { key: "skipped", label: "Skipped" },
        { key: "conflicts", label: "Conflicts" },
      ]
    : [
        { key: "valid", label: "Valid / ready" },
        { key: "skipped", label: "Skipped" },
        { key: "conflicts", label: "Conflicts" },
      ];

  const defaultCategory: ImportCategory = committed ? "added" : "valid";
  const activeCategory = tab && tabs.some((item) => item.key === tab) ? tab : defaultCategory;
  const categoryRows = rows.filter((row) => row.category === activeCategory);
  const countFor = (category: ImportCategory) =>
    data?.counts?.[category] ?? rows.filter((row) => row.category === category).length;

  const tiles: Array<[string, unknown]> = committed
    ? [
        ["Total rows", data?.totalRows],
        ["Status", data?.status ?? "—"],
        ["Added", countFor("added")],
        ["Updated", data?.updatedRows],
        // Conflicts are skipped during commit, so report the combined skip total.
        ["Skipped", countFor("skipped") + countFor("conflicts")],
        ["Conflicts", countFor("conflicts")],
      ]
    : [
        ["Total rows", data?.totalRows],
        ["Status", data?.status ?? "—"],
        ["Valid", countFor("valid")],
        ["Skipped", countFor("skipped")],
        ["Conflicts", countFor("conflicts")],
        ["Errors", data?.errorRows],
      ];

  const handleExport = () => {
    if (rows.length === 0) {
      toast.error("Nothing to export", { description: "This import batch has no detail rows." });
      return;
    }
    const sheets = tabs.map((item) => ({
      name: item.label.split(" ")[0] || "Details",
      rows: toExportRows(rows.filter((row) => row.category === item.key)),
      headers: DETAIL_HEADERS,
    }));
    const batchSuffix = batchId ? `-${batchId.slice(0, 8)}` : "";
    const date = new Date().toISOString().slice(0, 10);
    const { filename, rowCount } = downloadXlsxWorkbook(
      sheets,
      `employee-import-details${batchSuffix}-${date}.xlsx`,
    );
    toast.success("Import details exported", { description: `${rowCount} row(s) written to ${filename}.` });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl sm:max-w-5xl max-h-[calc(100dvh-2rem)] overflow-hidden flex flex-col gap-0 p-0">
        <DialogHeader className="px-5 pt-5 pb-3 border-b border-border/60 shrink-0">
          <DialogTitle className="flex flex-wrap items-center gap-2">
            Import details
            <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-2 py-0.5 text-[10px] font-medium text-success">
              <span className="size-1.5 animate-pulse rounded-full bg-success" /> Live
            </span>
          </DialogTitle>
          <DialogDescription>
            {data?.fileName || fallbackFileName || "Latest employee import"}
            {lastUpdated ? ` · updated ${lastUpdated}` : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 space-y-3 overflow-y-auto px-5 py-4 text-xs">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {tiles.map(([label, value]) => (
              <div key={String(label)} className="rounded border border-border/50 bg-muted/20 px-2 py-1.5">
                <div className="text-[10px] text-muted-foreground">{String(label)}</div>
                <div className="font-semibold">
                  {typeof value === "number" ? formatNumber(value) : detailText(value)}
                </div>
              </div>
            ))}
          </div>

          {error ? (
            <div className="rounded border border-danger/30 bg-danger/5 px-3 py-2 text-[11px] text-danger">
              {error}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {tabs.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={[
                    "rounded-md border px-2.5 py-1 text-[10px] font-medium",
                    activeCategory === item.key
                      ? "border-primary/30 bg-primary/5 text-primary"
                      : "border-border/60 text-muted-foreground hover:bg-muted/40",
                  ].join(" ")}
                >
                  {item.label} ({formatNumber(countFor(item.key))})
                </button>
              ))}
            </div>
            <div className="text-[10px] text-muted-foreground">Auto-refreshes every 4 seconds</div>
          </div>

          <div className="max-h-[52vh] overflow-auto rounded border border-border/50">
            <table className="w-full min-w-[760px] text-[10px]">
              <thead className="sticky top-0 bg-muted/30">
                <tr>
                  {DETAIL_HEADERS.map((header) => (
                    <th key={header} className="px-2 py-1.5 text-left font-medium text-muted-foreground">
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {categoryRows.length === 0 ? (
                  <tr>
                    <td colSpan={DETAIL_HEADERS.length} className="px-2 py-6 text-center text-muted-foreground">
                      {loading
                        ? "Loading import details…"
                        : rows.length === 0
                          ? "No import details yet."
                          : "No rows in this category."}
                    </td>
                  </tr>
                ) : (
                  categoryRows.map((row, idx) => (
                    <tr
                      key={`${String(row.row ?? idx)}-${String(row.empId ?? row.email ?? idx)}`}
                      className="border-t border-border/40"
                    >
                      <td className="px-2 py-1.5">{detailText(row.row)}</td>
                      <td className="px-2 py-1.5">{detailText(row.empId)}</td>
                      <td className="px-2 py-1.5">{detailText(row.name)}</td>
                      <td className="max-w-[220px] truncate px-2 py-1.5">{detailText(row.email)}</td>
                      <td className="max-w-[180px] truncate px-2 py-1.5">{detailText(row.currentProject)}</td>
                      <td className="max-w-[160px] truncate px-2 py-1.5">{detailText(row.manager)}</td>
                      <td className="max-w-[320px] px-2 py-1.5">{detailText(row.reason || row.status)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <DialogFooter className="sticky bottom-0 z-10 mt-0 shrink-0 border-t bg-background/95 px-5 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/85">
          <div className="mr-auto text-[10.5px] text-muted-foreground">
            {rows.length > 0 ? `${formatNumber(rows.length)} detail row(s) in this batch` : "No detail rows available."}
          </div>
          <Button variant="outline" onClick={() => void refresh()} disabled={!batchId || refreshing}>
            <RefreshCw className={refreshing ? "animate-spin" : undefined} /> Refresh
          </Button>
          <Button variant="outline" onClick={handleExport} disabled={rows.length === 0}>
            <Download /> Export Excel
          </Button>
          <Button onClick={() => onOpenChange(false)}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
