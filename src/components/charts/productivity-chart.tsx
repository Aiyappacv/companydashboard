"use client";

import * as React from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartTooltip } from "@/components/dashboard/chart-tooltip";
import { productivitySeries } from "@/lib/calculations";
import { sliceByRange } from "@/lib/utils/date";
import { formatNumber } from "@/lib/utils/format";
import type { DateRangePreset, Employee, Project } from "@/types";

export function ProductivityCapacityChart({
  projects,
  employees,
  granularity = "monthly",
  dateRange,
  asOf,
}: {
  projects: Project[];
  employees: Employee[];
  granularity?: "weekly" | "monthly" | "quarterly";
  dateRange: DateRangePreset;
  asOf: string;
}) {
  const data = React.useMemo(() => {
    const series = productivitySeries(projects, employees, granularity, asOf);
    return sliceByRange(series, dateRange, asOf).map((point) => ({
      ...point,
      utilizationPct: Number((point.utilization * 100).toFixed(1)),
    }));
  }, [projects, employees, granularity, asOf, dateRange]);

  if (data.length === 0) {
    return (
      <div className="grid h-[272px] place-items-center text-xs text-muted-foreground">
        No productivity data in this range.
      </div>
    );
  }

  return (
    <div className="h-[272px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 10, right: 6, left: -18, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 5" />
          <XAxis
            dataKey="label"
            axisLine={false}
            tickLine={false}
            tickMargin={8}
            minTickGap={12}
          />
          <YAxis
            yAxisId="hours"
            axisLine={false}
            tickLine={false}
            width={48}
            tickFormatter={(value: number) => formatNumber(value, true)}
          />
          <YAxis
            yAxisId="percent"
            orientation="right"
            domain={[0, 100]}
            hide
          />
          <Tooltip
            cursor={{ fill: "var(--muted)", opacity: 0.4 }}
            content={
              <ChartTooltip
                formatter={(value, name) =>
                  name === "Utilisation"
                    ? `${Number(value).toFixed(1)}%`
                    : `${formatNumber(Number(value))} h`
                }
              />
            }
          />
          <Bar
            yAxisId="hours"
            dataKey="plannedHours"
            name="Planned hours"
            fill="var(--chart-4)"
            fillOpacity={0.55}
            radius={[3, 3, 0, 0]}
            barSize={10}
            animationDuration={650}
          />
          <Bar
            yAxisId="hours"
            dataKey="actualHours"
            name="Actual hours"
            fill="var(--chart-1)"
            radius={[3, 3, 0, 0]}
            barSize={10}
            animationDuration={650}
          />
          <Line
            yAxisId="percent"
            type="monotone"
            dataKey="utilizationPct"
            name="Utilisation"
            stroke="var(--chart-2)"
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 3.5 }}
            animationDuration={700}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
