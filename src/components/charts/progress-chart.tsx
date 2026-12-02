"use client";

import * as React from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartTooltip } from "@/components/dashboard/chart-tooltip";
import { progressSeries } from "@/lib/calculations";
import { sliceByRange } from "@/lib/utils/date";
import type { DateRangePreset, Project } from "@/types";

export function ProgressChart({
  projects,
  granularity,
  dateRange,
  asOf,
}: {
  projects: Project[];
  granularity: "weekly" | "monthly" | "quarterly";
  dateRange: DateRangePreset;
  asOf: string;
}) {
  const data = React.useMemo(() => {
    const series = progressSeries(projects, granularity, asOf);
    return sliceByRange(series, dateRange, asOf).map((point) => ({
      ...point,
      plannedDisplay: Number((point.plannedPct * 100).toFixed(1)),
      actualDisplay: Number((point.actualPct * 100).toFixed(1)),
      gap: Number(((point.actualPct - point.plannedPct) * 100).toFixed(1)),
    }));
  }, [projects, granularity, asOf, dateRange]);

  if (data.length === 0) {
    return (
      <div className="grid h-[260px] place-items-center text-xs text-muted-foreground">
        No progress data in this range.
      </div>
    );
  }

  return (
    <div className="h-[260px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 14, left: -16, bottom: 0 }}>
          <defs>
            <linearGradient id="progressFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.28} />
              <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <CartesianGrid
            vertical={false}
            stroke="var(--border)"
            strokeDasharray="3 5"
          />
          <XAxis
            dataKey="label"
            axisLine={false}
            tickLine={false}
            tickMargin={8}
            minTickGap={16}
          />
          <YAxis
            domain={[0, 100]}
            ticks={[0, 25, 50, 75, 100]}
            axisLine={false}
            tickLine={false}
            tickFormatter={(value: number) => `${value}%`}
            width={46}
          />
          <Tooltip
            cursor={{ stroke: "var(--border)", strokeDasharray: "3 3" }}
            content={
              <ChartTooltip formatter={(value) => `${Number(value).toFixed(1)}%`} />
            }
          />
          <Area
            type="monotone"
            dataKey="actualDisplay"
            name="Actual progress"
            stroke="var(--chart-1)"
            strokeWidth={2.4}
            fill="url(#progressFill)"
            activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
            animationDuration={700}
          />
          <Line
            type="monotone"
            dataKey="plannedDisplay"
            name="Planned progress"
            stroke="var(--chart-4)"
            strokeWidth={1.6}
            strokeDasharray="5 4"
            dot={false}
            activeDot={{ r: 3 }}
            animationDuration={700}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
