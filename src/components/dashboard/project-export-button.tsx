"use client";

import * as React from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/components/providers/auth-provider";
import { apiFetchBlob } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type ExportFilters = {
  client?: string;
  stage?: string;
  status?: string;
  vendor?: string;
  manager?: string;
  workType?: string;
  search?: string;
  health?: string;
};

export function ProjectExportButton({
  label = "Export Data",
  className,
  filters = {},
  filteredCount,
  totalCount,
}: {
  label?: string;
  className?: string;
  filters?: ExportFilters;
  filteredCount?: number;
  totalCount?: number;
}) {
  const { hasPermission } = useAuth();
  const [exporting, setExporting] = React.useState(false);
  const [scopeOpen, setScopeOpen] = React.useState(false);

  const hasActiveFilters = Object.values(filters).some(Boolean);

  const doExport = React.useCallback(async (scope: "all" | "current_view") => {
    if (!hasPermission("projects.export")) {
      toast.error("Export not permitted", {
        description: "Your account does not have the projects.export permission.",
      });
      return;
    }
    setExporting(true);
    setScopeOpen(false);
    try {
      const params = new URLSearchParams();
      params.set("scope", scope);
      if (scope === "current_view") {
        for (const [k, v] of Object.entries(filters)) {
          if (v) params.set(k, v);
        }
      }
      const { blob, filename } = await apiFetchBlob(`/projects/export?${params.toString()}`);
      const downloadName = filename || `HAN_Digital_Project_Register_${new Date().toISOString().slice(0, 10)}.xlsx`;
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = downloadName;
      anchor.rel = "noopener";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      toast.success("Export ready", { description: `${downloadName} downloaded.` });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      toast.error("Export failed", { description: message });
    } finally {
      setExporting(false);
    }
  }, [filters, hasPermission]);

  const handleClick = () => {
    if (exporting) return;
    if (hasActiveFilters) {
      setScopeOpen(true);
    } else {
      void doExport("all");
    }
  };

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={handleClick}
        disabled={exporting}
        className={cn("gap-1.5", className)}
      >
        {exporting ? <Loader2 aria-hidden className="size-3.5 animate-spin" /> : <Download aria-hidden className="size-3.5" />}
        {exporting ? "Exporting…" : label}
      </Button>

      <Dialog open={scopeOpen} onOpenChange={setScopeOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Export project data</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-[12px]">
            <p className="text-muted-foreground">
              Choose the export scope. The workbook will include the latest saved PostgreSQL data.
            </p>
            <div className="grid gap-2">
              <Button variant="outline" className="justify-between" disabled={exporting} onClick={() => void doExport("current_view")}>
                <span>Export Current View</span>
                <span className="text-muted-foreground">{typeof filteredCount === "number" ? `${filteredCount} records` : "Filtered"}</span>
              </Button>
              <Button variant="outline" className="justify-between" disabled={exporting} onClick={() => void doExport("all")}>
                <span>Export All Projects</span>
                <span className="text-muted-foreground">{typeof totalCount === "number" ? `${totalCount} records` : "All"}</span>
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
