"use client";

import * as React from "react";
import { Database, Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatDateTime } from "@/lib/utils/date";
import { cn } from "@/lib/utils";

export function DemoBadge({ className }: { className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            className={cn(
              "inline-flex h-5 items-center gap-1 rounded-full border border-warning/40 bg-warning/12 px-2 text-[10px] font-semibold tracking-wide text-foreground",
              className,
            )}
          />
        }
      >
        <span aria-hidden className="status-dot bg-warning" />
        DEMO DATA
      </TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-64">
        Seeded demonstration dataset for FALLKM TECH LLP. No live production or personal data is
        used. Every number is computed from the shared typed data layer.
      </TooltipContent>
    </Tooltip>
  );
}

export function FreshnessIndicator({
  asOf,
  className,
}: {
  asOf: string;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="hidden items-center gap-2 text-[11px] text-muted-foreground lg:flex">
        <span className="relative flex size-2">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60" />
          <span className="relative inline-flex size-2 rounded-full bg-success" />
        </span>
        <span className="tabular-nums">Snapshot · {formatDateTime(asOf)}</span>
      </div>
      <span className="hidden text-muted-foreground/40 lg:inline">·</span>
      <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-card px-2 py-1 text-[10px] font-semibold tracking-wide text-muted-foreground">
        <Database aria-hidden className="size-3" />
        DEMO
      </span>
    </div>
  );
}

export function InfoTip({ children }: { children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<button type="button" className="text-muted-foreground/70 transition-colors hover:text-foreground" />}
      >
        <Info aria-hidden className="size-3.5" />
        <span className="sr-only">More information</span>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-64 leading-relaxed">
        {children}
      </TooltipContent>
    </Tooltip>
  );
}
