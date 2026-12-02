"use client";

import * as React from "react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartTooltip } from "@/components/dashboard/chart-tooltip";
import { productivitySeries } from "@/lib/calculations";
import { sliceByRange } from "@/lib/utils/date";
import { formatAHT } from "@/lib/utils/format";
import type { DateRangePreset, Employee, Project } from "@/types";

export function AhtTrendChart({
  projects,
  employees,
  granularity,
  dateRange,
  asOf,
}: {
  projects: Project[];
  employees: Employee[];
  granularity: "weekly" | "monthly" | "quarterly";
  dateRange: DateRangePreset;
  asOf: string;
}) {
  const data = React.useMemo(() => {
    const series = productivitySeries(projects, employees, granularity, asOf);
    return sliceByRange(series, dateRange, asOf).map((point) => ({
      ...point,
      expectedDisplay: point.expectedAHT,
      actualDisplay: point.actualAHT,
    }));
  }, [projects, employees, granularity, asOf, dateRange]);

  if (data.length === 0) {
    return (
      <div className="grid h-[260px] place-items-center text-xs text-muted-foreground">
        No handle-time data in this range.
      </div>
    );
  }

  const planned = data[0]?.expectedDisplay ?? 0;

  return (
    <div className="h-[252px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 10, left: -6, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 5" />
          <XAxis
            dataKey="label"
            axisLine={false}
            tickLine={false}
            tickMargin={8}
            minTickGap={16}
          />
          <YAxis
            axisLine={false}
            tickLine={false}
            width={48}
            tickFormatter={(value: number) => `${Math.round(value)}s`}
            domain={["dataMin - 30", "dataMax + 30"]}
          />
          <ReferenceLine
            y={planned}
            stroke="var(--chart-4)"
            strokeDasharray="4 4"
            strokeOpacity={0.65}
          />
          <Tooltip
            content={
              <ChartTooltip
                formatter={(value, name) => `${formatAHT(Number(value))} ${name}`}
              />
            }
          />
          <Legend
            verticalAlign="top"
            height={26}
            iconType="plainline"
            iconSize={14}
            wrapperStyle={{ fontSize: 10, color: "var(--muted-foreground)" }}
          />
          <Line
            type="monotone"
            dataKey="expectedDisplay"
            name="Expected AHT"
            stroke="var(--chart-4)"
            strokeWidth={1.6}
            strokeDasharray="5 4"
            dot={false}
            animationDuration={650}
          />
          <Line
            type="monotone"
            dataKey="actualDisplay"
            name="Actual AHT"
            stroke="var(--chart-1)"
            strokeWidth={2.4}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
            animationDuration={700}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
