"use client";

import * as React from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { downloadFile, toCSV } from "@/lib/utils/format";
import { cn } from "@/lib/utils";

export function ExportButton({
  filename,
  rows,
  columns,
  label = "Export CSV",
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
    const csv = toCSV(rows, columns);
    downloadFile(filename, csv);
    toast.success("Export ready", {
      description: `${rows.length} rows written to ${filename}.`,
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
