"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { Boxes, TriangleAlert } from "lucide-react";
import type { SignalNode } from "@/components/charts/signal-canvas";
import { Skeleton } from "@/components/ui/skeleton";

const SignalCanvas = dynamic(
  () => import("@/components/charts/signal-canvas"),
  {
    ssr: false,
    loading: () => <Skeleton className="h-full w-full rounded-none bg-transparent" />,
  },
);

const RAG_COLOR = {
  on_track: "#4cae7f",
  at_risk: "#dcae55",
  delayed: "#cd6a58",
} as const;

export function buildSignalNodes(
  entries: { id: string; rag: "on_track" | "at_risk" | "delayed" }[],
): SignalNode[] {
  return entries.map((entry, index) => {
    const count = entries.length;
    const y = 1 - (index / Math.max(1, count - 1)) * 2;
    const radius = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = index * 2.399963;
    return {
      id: entry.id,
      rag: entry.rag,
      color: RAG_COLOR[entry.rag],
      size: entry.rag === "delayed" ? 0.15 : entry.rag === "at_risk" ? 0.13 : 0.105,
      position: [
        Math.cos(theta) * radius * 2.35,
        y * 1.55,
        Math.sin(theta) * radius * 2.35,
      ] as [number, number, number],
    };
  });
}

function StaticField({ nodes }: { nodes: SignalNode[] }) {
  return (
    <div className="relative h-full w-full">
      <svg
        aria-hidden
        viewBox="0 0 300 180"
        className="absolute inset-0 h-full w-full"
        fill="none"
      >
        <ellipse cx="150" cy="90" rx="96" ry="38" stroke="var(--border)" strokeDasharray="3 4" />
        <ellipse cx="150" cy="90" rx="68" ry="26" stroke="var(--border)" strokeDasharray="3 4" />
        <ellipse cx="150" cy="90" rx="112" ry="54" stroke="var(--border)" opacity="0.5" />
        <circle cx="150" cy="90" r="17" fill="var(--chart-1)" opacity="0.16" />
        <circle cx="150" cy="90" r="9" fill="var(--chart-1)" opacity="0.55" />
        {nodes.map((node) => {
          const x = 150 + (node.position[0] / 2.7) * 110;
          const y = 90 - (node.position[1] / 1.7) * 58;
          return (
            <g key={node.id}>
              <line
                x1="150"
                y1="90"
                x2={x}
                y2={y}
                stroke={node.color}
                strokeWidth="0.6"
                opacity="0.35"
              />
              <circle cx={x} cy={y} r={node.size * 24} fill={node.color} opacity="0.9" />
              <circle cx={x} cy={y} r={node.size * 44} fill={node.color} opacity="0.12" />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

let webglSnapshot: boolean | null = null;

function getWebglSnapshot(): boolean {
  if (webglSnapshot !== null) return webglSnapshot;
  try {
    const canvas = document.createElement("canvas");
    webglSnapshot = Boolean(
      canvas.getContext("webgl2") ||
        canvas.getContext("webgl") ||
        canvas.getContext("experimental-webgl"),
    );
  } catch {
    webglSnapshot = false;
  }
  return webglSnapshot;
}

function subscribeToWebgl(): () => void {
  return () => {};
}

export function SignalScene({
  nodes,
  fallbackReason,
  className,
}: {
  nodes: SignalNode[];
  fallbackReason?: string;
  className?: string;
}) {
  const webgl = React.useSyncExternalStore(
    subscribeToWebgl,
    getWebglSnapshot,
    () => false,
  );

  return (
    <div className={className}>
      <div className="relative h-[210px] w-full overflow-hidden rounded-xl border border-border/60 bg-[radial-gradient(ellipse_at_50%_45%,color-mix(in_oklch,var(--chart-1)_12%,transparent),transparent_70%)]">
        <div className="absolute inset-0 grid-paper opacity-30" />
        {webgl === true ? (
          <SignalCanvas nodes={nodes} />
        ) : (
          <StaticField nodes={nodes} />
        )}
        {webgl === false ? (
          <div className="absolute right-2 bottom-2 flex items-center gap-1 rounded-full border border-border/70 bg-card/85 px-2 py-0.5 text-[9px] text-muted-foreground">
            <TriangleAlert className="size-2.5" />
            {fallbackReason ?? "2D fallback · WebGL unavailable"}
          </div>
        ) : null}
        <div className="pointer-events-none absolute top-2.5 left-3 flex items-center gap-1.5 text-[9px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
          <Boxes className="size-3" />
          Signal field
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 px-0.5 text-[9.5px] text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <span className="size-1.5 rounded-full bg-[#4cae7f]" /> On track
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="size-1.5 rounded-full bg-[#dcae55]" /> At risk
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="size-1.5 rounded-full bg-[#cd6a58]" /> Delayed
        </span>
        <span className="ml-auto text-muted-foreground/70">Live project orbit · decorative</span>
      </div>
    </div>
  );
}
