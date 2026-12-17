"use client";

import * as echarts from "echarts";
import { useEffect, useRef } from "react";

export type ChartSpec =
  | { kind: "line"; points: [string, number][]; label?: string } // one series over time (YYYY-MM-DD); label in tooltip
  | { kind: "barH"; categories: string[]; values: number[] } // ranked bars, value at the tip
  | { kind: "columns"; categories: string[]; series: { name: string; values: number[] }[] };

const compact = new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 });
const full = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });
const dayMonth = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });
const longDate = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "UTC" });

function tokens(el: HTMLElement) {
  const s = getComputedStyle(el);
  const v = (name: string) => s.getPropertyValue(name).trim();
  return {
    series: [v("--series-1"), v("--series-2")],
    text: v("--text-primary"),
    muted: v("--text-secondary"),
    grid: v("--gridline"),
    axis: v("--baseline"),
    surface: v("--surface-1"),
  };
}

function option(spec: ChartSpec, t: ReturnType<typeof tokens>): echarts.EChartsOption {
  const axisLabel = { color: t.muted, fontSize: 12 };
  const valueAxis = {
    type: "value" as const,
    axisLabel: { ...axisLabel, formatter: (v: number) => compact.format(v) },
    splitLine: { lineStyle: { color: t.grid, width: 1, type: "solid" as const } },
  };
  const categoryAxis = { axisLine: { lineStyle: { color: t.axis } }, axisTick: { show: false }, axisLabel };
  const tooltip = {
    backgroundColor: t.surface,
    borderColor: t.grid,
    textStyle: { color: t.text },
    valueFormatter: (v: unknown) => full.format(Number(v)),
  };
  const base = { animation: false, textStyle: { fontFamily: "inherit" }, color: t.series };

  if (spec.kind === "line") {
    return {
      ...base,
      grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
      tooltip: {
        ...tooltip,
        trigger: "axis",
        axisPointer: { type: "line", lineStyle: { color: t.axis, type: "solid" } },
        // Value first, then the series name; numbers and dates only, so no untrusted text reaches the HTML.
        formatter: (p) => {
          const [ts, v] = (Array.isArray(p) ? p[0] : p).value as [string, number];
          return `${longDate.format(new Date(`${ts}T00:00:00Z`))}<br/><b>Rp ${full.format(v)}</b> ${spec.label ?? "penjualan"}`;
        },
      },
      xAxis: {
        type: "time",
        minInterval: 24 * 3600 * 1000, // daily data: no sub-day ticks
        ...categoryAxis,
        axisLabel: { ...axisLabel, formatter: (v: number) => dayMonth.format(new Date(v)) },
      },
      yAxis: valueAxis,
      series: [
        {
          type: "line",
          name: spec.label ?? "Penjualan",
          data: spec.points,
          showSymbol: spec.points.length < 2, // a single day has no line to draw
          symbolSize: 8,
          lineStyle: { width: 2, cap: "round", join: "round" },
          areaStyle: { opacity: 0.1 },
          emphasis: { itemStyle: { borderColor: t.surface, borderWidth: 2 } },
        },
      ],
    };
  }
  if (spec.kind === "barH") {
    return {
      ...base,
      grid: { left: 8, right: 56, top: 8, bottom: 8, containLabel: true },
      tooltip: { ...tooltip, trigger: "item" },
      xAxis: { ...valueAxis, axisLabel: { show: false } },
      yAxis: { type: "category", inverse: true, data: spec.categories, ...categoryAxis },
      series: [
        {
          type: "bar",
          data: spec.values,
          barMaxWidth: 24,
          itemStyle: { borderRadius: [0, 4, 4, 0] },
          label: { show: true, position: "right", color: t.text, formatter: (p) => compact.format(Number(p.value)) },
        },
      ],
    };
  }
  return {
    ...base,
    grid: { left: 8, right: 16, top: 40, bottom: 8, containLabel: true },
    legend: { top: 0, left: 0, icon: "rect", itemWidth: 12, itemHeight: 12, textStyle: { color: t.muted } },
    tooltip: { ...tooltip, trigger: "item" },
    xAxis: { type: "category", data: spec.categories, ...categoryAxis },
    yAxis: valueAxis,
    series: spec.series.map((s) => ({
      type: "bar" as const,
      name: s.name,
      data: s.values,
      barMaxWidth: 24,
      barGap: "8%",
      itemStyle: { borderRadius: [4, 4, 0, 0] },
    })),
  };
}

export function EChart({ spec, label, height }: { spec: ChartSpec; label: string; height?: number }) {
  // Ranked bars: 24px bar + air per row, so few categories do not spread over a fixed height.
  const h = height ?? (spec.kind === "barH" ? Math.max(96, spec.categories.length * 40 + 16) : 280);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const chart = echarts.init(el, null, { renderer: "svg" });
    const draw = () => chart.setOption(option(spec, tokens(el)), true);
    draw();
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    dark.addEventListener("change", draw);
    const resize = new ResizeObserver(() => chart.resize());
    resize.observe(el);
    return () => {
      dark.removeEventListener("change", draw);
      resize.disconnect();
      chart.dispose();
    };
  }, [spec]);
  return <div ref={ref} role="img" aria-label={label} style={{ width: "100%", height: h }} />;
}
