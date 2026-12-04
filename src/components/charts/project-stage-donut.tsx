"use client";

import * as React from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Sector, Tooltip } from "recharts";
import type { PieSectorShapeProps } from "recharts";
import { ChartTooltip } from "@/components/dashboard/chart-tooltip";
import { cn } from "@/lib/utils";
import { formatNumber, formatPercent } from "@/lib/utils/format";

export type StageDistributionItem = {
  stage: string;
  count: number;
  percent: number;
};

export type StageDistributionData = {
  totalProjects: number;
  stages: StageDistributionItem[];
  topStage: string | null;
  topStageCount: number;
};

const PALETTE = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5, #7c8db5)",
  "var(--chart-6, #b07d62)",
  "var(--chart-7, #94a3b8)",
];

function colorForStage(stage: string, index: number): string {
  const known: Record<string, string> = {
    "RFI/RFP": "var(--chart-3)",
    Pilot: "var(--chart-4)",
    Production: "var(--chart-2)",
    "Not Started": "var(--chart-7, #94a3b8)",
    Completed: "var(--chart-1)",
  };
  return known[stage] ?? PALETTE[index % PALETTE.length];
}

export function ProjectStageDonut({
  data,
  loading,
  selectedStage,
  onSelectStage,
}: {
  data: StageDistributionData | null;
  loading: boolean;
  selectedStage?: string | null;
  onSelectStage: (stage: string | null) => void;
}) {
  const stages = data?.stages ?? [];
  const total = data?.totalProjects ?? 0;
  const chartData = stages.map((s, i) => ({
    ...s,
    name: s.stage,
    value: s.count,
    color: colorForStage(s.stage, i),
  }));

  const activeIndex = selectedStage ? chartData.findIndex((d) => d.stage === selectedStage) : -1;
  const selected = activeIndex >= 0 ? chartData[activeIndex] : null;

  if (!loading && total === 0) {
    return (
      <div className="flex h-[320px] flex-col items-center justify-center rounded-xl border border-dashed border-border/70 bg-muted/10 text-center">
        <div className="text-[12px] font-medium text-foreground">No projects in current scope</div>
        <div className="mt-1 text-[11px] text-muted-foreground">
          Adjust filters or import project data to see stage distribution.
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="relative h-[178px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={chartData}
              dataKey="value"
              nameKey="name"
              innerRadius={58}
              outerRadius={79}
              paddingAngle={3}
              cornerRadius={6}
              startAngle={90}
              endAngle={-270}
              strokeWidth={0}
              animationDuration={750}
              shape={(props: PieSectorShapeProps) => {
                const isSelected = props.index === activeIndex;
                return (
                  <Sector
                    {...props}
                    innerRadius={(props.innerRadius ?? 58) - (isSelected ? 2 : 0)}
                    outerRadius={(props.outerRadius ?? 79) + (isSelected ? 4 : 0)}
                  />
                );
              }}
              onClick={(_, index) => {
                const item = chartData[index];
                if (!item) return;
                onSelectStage(selectedStage === item.stage ? null : item.stage);
              }}
              style={{ cursor: "pointer" }}
            >
              {chartData.map((entry) => (
                <Cell
                  key={entry.stage}
                  fill={entry.color}
                  opacity={selectedStage && selectedStage !== entry.stage ? 0.35 : 1}
                />
              ))}
            </Pie>
            <Tooltip
              content={
                <ChartTooltip
                  formatter={(value, _name, item) => {
                    const p = item?.payload as { percent?: number } | undefined;
                    return `${formatNumber(Number(value))} projects · ${formatPercent((p?.percent ?? 0) / 100, 1)}`;
                  }}
                />
              }
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="text-center">
            <div className="metric-numeral text-[1.75rem] leading-none font-semibold">
              {loading ? "—" : formatNumber(selected ? selected.count : total)}
            </div>
            <div className="mt-1 text-[9px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
              {selected ? selected.stage : "PROJECTS"}
            </div>
            {selected ? (
              <div className="mt-0.5 text-[10px] text-muted-foreground">
                {formatPercent(selected.percent / 100, 1)}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 px-1 sm:grid-cols-3">
        {chartData.map((entry) => {
          const active = selectedStage === entry.stage;
          return (
            <button
              key={entry.stage}
              type="button"
              onClick={() => onSelectStage(active ? null : entry.stage)}
              className={cn(
                "rounded-xl border px-2.5 py-2 text-left transition-colors",
                active ? "border-primary/30 bg-primary/6" : "border-border/60 bg-muted/25 hover:bg-muted/40",
              )}
            >
              <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                <span className="size-2 rounded-[3px]" style={{ background: entry.color }} />
                <span className="truncate">{entry.stage}</span>
              </div>
              <div className="mt-0.5 flex items-baseline gap-1">
                <span className="metric-numeral text-sm font-semibold">{entry.count}</span>
                <span className="text-[9.5px] text-muted-foreground">
                  {formatPercent(entry.percent / 100, 1)}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      <div className="mt-1 flex items-center justify-between border-t border-border/60 px-2 pt-2 text-[10.5px] text-muted-foreground">
        <span>
          <span className="font-semibold text-foreground">{formatNumber(total)}</span> in scope
        </span>
        <span>
          Top stage{" "}
          <span className="font-semibold text-foreground">
            {data?.topStage ? `${data.topStage} (${formatPercent((data.topStageCount / (total || 1)), 0)})` : "—"}
          </span>
        </span>
      </div>
    </div>
  );
}
