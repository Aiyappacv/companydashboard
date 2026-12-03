"use client";

import * as React from "react";
import Link from "next/link";
import { Home, RefreshCw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  React.useEffect(() => {
    console.error("Dashboard route failed to render", error);
  }, [error]);

  return (
    <div className="grid min-h-[60svh] place-items-center">
      <div className="neu-panel w-full max-w-lg rounded-2xl p-6 text-center sm:p-8">
        <span className="neu-inset mx-auto grid size-12 place-items-center rounded-xl text-danger">
          <TriangleAlert className="size-5" />
        </span>
        <p className="eyebrow mt-4">View interrupted</p>
        <h1 className="mt-1 font-heading text-xl font-semibold">
          This view could not be rendered
        </h1>
        <p className="mx-auto mt-2 max-w-sm text-[12.5px] leading-relaxed text-muted-foreground">
          The dashboard shell is still available. Retry this view, or return to the
          overview and re-apply the filters. Demo data is read-only and was not changed.
        </p>
        {error.digest ? (
          <p className="mt-2 font-mono text-[10px] text-muted-foreground">
            Reference: {error.digest}
          </p>
        ) : null}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <Button size="sm" onClick={reset}>
            <RefreshCw className="size-3.5" /> Retry view
          </Button>
          <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/" />}>
            <Home className="size-3.5" /> Back to overview
          </Button>
        </div>
      </div>
    </div>
  );
}
