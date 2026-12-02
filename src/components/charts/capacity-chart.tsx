"use client";

import * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartTooltip } from "@/components/dashboard/chart-tooltip";
import type { CapacityPlan, Project } from "@/types";

export function CapacityCoverageChart({
  plans,
  projects,
  limit = 8,
}: {
  plans: CapacityPlan[];
  projects: Project[];
  limit?: number;
}) {
  const projectMap = React.useMemo(
    () => new Map(projects.map((project) => [project.id, project])),
    [projects],
  );

  const data = React.useMemo(
    () =>
      [...plans]
        .sort((a, b) => b.requiredFte - a.requiredFte)
        .slice(0, limit)
        .map((plan) => {
          const project = projectMap.get(plan.projectId);
          return {
            code: project?.code.replace("FKL-", "") ?? plan.projectId,
            name: project?.name ?? "",
            allocated: Number(plan.allocatedFte.toFixed(1)),
            required: Number(plan.requiredFte.toFixed(1)),
            gap: Number(plan.capacityGap.toFixed(1)),
            recommendation: plan.recommendation,
          };
        })
        .reverse(),
    [plans, projectMap, limit],
  );

  if (data.length === 0) {
    return (
      <div className="grid h-[260px] place-items-center text-xs text-muted-foreground">
        No capacity data for this filter set.
      </div>
    );
  }

  return (
    <div className="h-[272px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 4, right: 18, left: 2, bottom: 0 }}
          barGap={2}
        >
          <CartesianGrid horizontal={false} stroke="var(--border)" strokeDasharray="3 5" />
          <XAxis
            type="number"
            axisLine={false}
            tickLine={false}
            tickFormatter={(value: number) => `${value}`}
            width={38}
          />
          <YAxis
            type="category"
            dataKey="code"
            axisLine={false}
            tickLine={false}
            width={52}
            tick={{ fontSize: 10 }}
          />
          <ReferenceLine x={0} stroke="var(--border)" />
          <Tooltip
            cursor={{ fill: "var(--muted)", opacity: 0.45 }}
            content={
              <ChartTooltip
                labelFormatter={(label) => {
                  const entry = data.find((item) => item.code === String(label));
                  return entry ? `${label} · ${entry.name}` : label;
                }}
                formatter={(value) => `${Number(value).toFixed(1)} FTE`}
              />
            }
          />
          <Bar
            dataKey="allocated"
            name="Allocated"
            fill="var(--chart-4)"
            radius={[0, 3, 3, 0]}
            barSize={7}
            animationDuration={650}
          />
          <Bar
            dataKey="required"
            name="Required"
            fill="var(--chart-1)"
            radius={[0, 3, 3, 0]}
            barSize={7}
            animationDuration={650}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
