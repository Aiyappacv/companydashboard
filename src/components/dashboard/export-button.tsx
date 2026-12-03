"use client";

import * as React from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import * as XLSX from "xlsx";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function ExportButton({
  filename,
  rows,
  columns,
  label = "Export Excel",
  size = "sm",
  variant = "outline",
  className,
  disabled,
}: {
  filename: string;
  rows: Record<string, string | number | null | undefined>[];
  columns?: { key: string; label: string }[];
  label?: string;
  size?: "xs" | "sm" | "default";
  variant?: "outline" | "ghost" | "secondary" | "default";
  className?: string;
  disabled?: boolean;
}) {
  const handleExport = React.useCallback(() => {
    if (rows.length === 0) {
      toast.error("Nothing to export", {
        description: "The current filters return no rows.",
      });
      return;
    }
    const keys = columns?.map((column) => column.key) ?? Object.keys(rows[0] ?? {});
    const labels = columns?.map((column) => column.label) ?? keys;
    const data = rows.map((row) => {
      const out: Record<string, string | number> = {};
      keys.forEach((key, i) => {
        const v = row[key];
        out[labels[i] ?? key] = v == null ? "" : typeof v === "number" ? v : String(v);
      });
      return out;
    });
    const ws = XLSX.utils.json_to_sheet(data, { header: labels });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Data");
    const outName = filename.replace(/\.csv$/i, ".xlsx").match(/\.xlsx$/i) ? filename.replace(/\.csv$/i, ".xlsx") : `${filename}.xlsx`;
    XLSX.writeFile(wb, outName);
    toast.success("Export ready", {
      description: `${rows.length} rows written to ${outName}.`,
    });
  }, [columns, filename, rows]);

  return (
    <Button
      variant={variant}
      size={size}
      onClick={handleExport}
      disabled={disabled}
      className={cn("gap-1.5", className)}
    >
      <Download aria-hidden className="size-3.5" />
      {label}
    </Button>
  );
}
