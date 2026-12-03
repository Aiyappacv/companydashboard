"use client";

import * as React from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { ChartTooltip } from "@/components/dashboard/chart-tooltip";
import { formatNumber, formatPercent } from "@/lib/utils/format";
import type { DashboardSummary } from "@/types";

export function WorkforceDonut({ summary }: { summary: DashboardSummary }) {
  const other = summary.otherHeadcount ?? 0;
  const data = React.useMemo(
    () => [
      { name: "FTE", value: summary.fteHeadcount, color: "var(--chart-1)" },
      { name: "Contract", value: summary.contractHeadcount, color: "var(--chart-2)" },
      { name: "Other", value: other, color: "var(--chart-4, #94a3b8)" },
    ],
    [summary.fteHeadcount, summary.contractHeadcount, other],
  );

  const total = summary.totalWorkforce;
  const fteShare = total ? summary.fteHeadcount / total : 0;

  return (
    <div className="flex flex-col gap-1">
      <div className="relative h-[178px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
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
            <div className="metric-numeral text-[1.75rem] leading-none font-semibold">
              {formatNumber(total)}
            </div>
            <div className="mt-1 text-[9px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
              people
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 px-2">
        {data.map((entry) => (
          <div key={entry.name} className="rounded-xl border border-border/60 bg-muted/25 px-2.5 py-2">
            <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
              <span className="size-2 rounded-[3px]" style={{ background: entry.color }} />
              {entry.name}
            </div>
            <div className="mt-0.5 flex items-baseline gap-1">
              <span className="metric-numeral text-sm font-semibold">{entry.value}</span>
              <span className="text-[9.5px] text-muted-foreground">
                {formatPercent(entry.value / total, 0)}
              </span>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-1 flex items-center justify-between border-t border-border/60 px-2 pt-2 text-[10.5px] text-muted-foreground">
        <span>
          <span className="font-semibold text-foreground">{summary.availableHeadcount}</span> on bench
        </span>
        <span>
          FTE share <span className="font-semibold text-foreground">{formatPercent(fteShare, 0)}</span>
        </span>
      </div>
    </div>
  );
}
