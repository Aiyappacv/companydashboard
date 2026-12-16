"use client";

import * as React from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { ChartTooltip } from "@/components/dashboard/chart-tooltip";
import { formatNumber, formatPercent } from "@/lib/utils/format";
import type { DashboardSummary } from "@/types";

export function WorkforceDonut({ summary }: { summary: DashboardSummary }) {
  const other = (summary as { supportStaffHeadcount?: number }).supportStaffHeadcount ?? summary.otherHeadcount ?? 0;
  const data = React.useMemo(
    () => [
      { name: "FTE", value: summary.fteHeadcount, color: "var(--chart-1)" },
      { name: "Freelancers", value: summary.contractHeadcount, color: "var(--chart-2)" },
      { name: "Support Staff", value: other, color: "var(--chart-4, #94a3b8)" },
    ],
    [summary.fteHeadcount, summary.contractHeadcount, other],
  );

  const total = summary.totalWorkforce;

  return (
    <div className="flex flex-col">
      <div className="relative mx-auto h-[150px] w-full max-w-[240px]">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              innerRadius={50}
              outerRadius={68}
              paddingAngle={3}
              cornerRadius={6}
              startAngle={90}
              endAngle={-270}
              strokeWidth={0}
              animationDuration={750}
            >
              {data.map((entry) => (
                <Cell key={entry.name} fill={entry.color} />
              ))}
            </Pie>
            <Tooltip
              content={
                <ChartTooltip
                  formatter={(value) =>
                    `${formatNumber(Number(value))} · ${formatPercent(Number(value) / total, 0)}`
                  }
                />
              }
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="text-center">
            <div className="metric-numeral text-[1.55rem] leading-none font-semibold text-foreground">
              {formatNumber(total)}
            </div>
            <div className="mt-1 text-[9px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
              people
            </div>
          </div>
        </div>
      </div>

      <div className="mt-1 grid grid-cols-3 gap-2">
        {data.map((entry) => (
          <div key={entry.name} className="min-w-0 rounded-lg bg-muted/20 px-2 py-1.5">
            <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
              <span className="size-1.5 shrink-0 rounded-full" style={{ background: entry.color }} />
              <span className="truncate">{entry.name}</span>
            </div>
            <div className="mt-0.5 flex items-baseline gap-1">
              <span className="metric-numeral text-[13px] font-semibold text-foreground">{formatNumber(entry.value)}</span>
              <span className="text-[9.5px] text-muted-foreground">
                {formatPercent(total ? entry.value / total : 0, 0)}
              </span>
            </div>
          </div>
        ))}
      </div>

    </div>
  );
}
