import * as React from "react";

export interface TooltipItem {
  name?: string | number;
  value?: string | number;
  color?: string;
  dataKey?: string | number;
  payload?: Record<string, unknown>;
}

export function ChartTooltip({
  active,
  payload,
  label,
  formatter,
  labelFormatter,
  footer,
}: {
  active?: boolean;
  payload?: TooltipItem[];
  label?: string | number;
  formatter?: (value: string | number, name: string, item: TooltipItem) => React.ReactNode;
  labelFormatter?: (label: string | number) => React.ReactNode;
  footer?: React.ReactNode;
}) {
  if (!active || !payload || payload.length === 0) return null;

  return (
    <div className="chart-tooltip z-50 min-w-40">
      {label !== undefined ? (
        <div className="mb-1.5 text-[10px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
          {labelFormatter ? labelFormatter(label) : label}
        </div>
      ) : null}
      <div className="space-y-1">
        {payload.map((item, index) => (
          <div
            key={`${item.dataKey ?? item.name ?? index}`}
            className="flex items-center justify-between gap-4 text-xs"
          >
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span
                aria-hidden
                className="size-2 rounded-[3px]"
                style={{ background: item.color ?? "var(--chart-1)" }}
              />
              {item.name}
            </span>
            <span className="metric-numeral font-semibold text-foreground">
              {formatter
                ? formatter(item.value ?? "—", String(item.name ?? ""), item)
                : item.value}
            </span>
          </div>
        ))}
      </div>
      {footer ? <div className="mt-1.5 border-t border-border/60 pt-1.5">{footer}</div> : null}
    </div>
  );
}
