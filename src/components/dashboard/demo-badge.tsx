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

function formatRelativeAge(iso: string, nowMs: number): string | null {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  const diffSec = Math.max(0, Math.floor((nowMs - t) / 1000));
  if (diffSec < 45) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} hr${diffHr === 1 ? "" : "s"} ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay} day${diffDay === 1 ? "" : "s"} ago`;
}

export function FreshnessIndicator({
  asOf,
  refreshedAt,
  isRefreshing = false,
  className,
}: {
  asOf?: string | null;
  refreshedAt?: string | null;
  isRefreshing?: boolean;
  className?: string;
}) {
  // Defer current-time reads to effects to avoid Next.js prerender blocking on Date.now().
  const [nowMs, setNowMs] = React.useState<number | null>(null);

  React.useEffect(() => {
    const tick = () => setNowMs(Date.now());
    tick();
    const id = window.setInterval(tick, 30_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const snapshotSource = refreshedAt || asOf || null;
  const absolute = snapshotSource ? formatDateTime(snapshotSource) : null;
  const relative = snapshotSource && nowMs !== null ? formatRelativeAge(snapshotSource, nowMs) : null;
  const ageMs = snapshotSource && nowMs !== null ? nowMs - new Date(snapshotSource).getTime() : null;
  const stale =
    !snapshotSource ||
    Number.isNaN(new Date(snapshotSource).getTime()) ||
    (ageMs !== null && ageMs > 30 * 60 * 1000);
  const label = !snapshotSource
    ? "Snapshot unavailable"
    : relative && relative !== "just now"
      ? `Snapshot · Updated ${relative}`
      : `Snapshot · ${absolute ?? "unavailable"}`;

  const dotClass = !snapshotSource
    ? "bg-muted-foreground/50"
    : isRefreshing
      ? "bg-primary"
      : stale
        ? "bg-warning"
        : "bg-success";

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="hidden items-center gap-2 text-[11px] text-muted-foreground lg:flex" title={absolute ? `Data snapshot: ${absolute}` : "Data snapshot unavailable"}>
        <span className="relative flex size-2 shrink-0" aria-hidden>
          {!stale && snapshotSource ? (
            <span className={cn("absolute inline-flex size-full animate-ping rounded-full opacity-60", dotClass)} />
          ) : null}
          <span className={cn("relative inline-flex size-2 rounded-full", dotClass)} />
        </span>
        <span className="tabular-nums">
          {label}
          {stale && snapshotSource ? <span className="ml-1 text-warning">(stale)</span> : null}
        </span>
      </div>
      <span className="hidden text-muted-foreground/40 lg:inline" aria-hidden>·</span>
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
