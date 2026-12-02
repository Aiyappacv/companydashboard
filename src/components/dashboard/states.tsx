import * as React from "react";
import { Inbox, RefreshCw, SearchX, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export function EmptyState({
  title,
  description,
  action,
  icon: Icon = Inbox,
  className,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border/80 bg-muted/25 px-6 py-10 text-center",
        className,
      )}
    >
      <span className="neu-inset grid size-11 place-items-center rounded-xl text-muted-foreground">
        <Icon className="size-5" />
      </span>
      <div className="max-w-sm">
        <h3 className="font-heading text-sm font-semibold">{title}</h3>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  );
}

export function NoResults({
  query,
  onReset,
}: {
  query?: string;
  onReset: () => void;
}) {
  return (
    <EmptyState
      icon={SearchX}
      title="No matches for this view"
      description={
        query
          ? `Nothing matches “${query}” with the current filters. Clear the search or widen the filter set.`
          : "No records match the current filters. Clear them to return to the full programme."
      }
      action={
        <Button variant="outline" size="sm" onClick={onReset}>
          Clear all filters
        </Button>
      }
    />
  );
}

export function ErrorState({
  title = "Could not load this view",
  description = "The data service did not respond. Retry the request or check the service health indicator.",
  onRetry,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
}) {
  return (
    <EmptyState
      icon={TriangleAlert}
      title={title}
      description={description}
      action={
        onRetry ? (
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RefreshCw className="size-3.5" /> Retry
          </Button>
        ) : undefined
      }
      className="border-danger/30 bg-danger/5"
    />
  );
}
