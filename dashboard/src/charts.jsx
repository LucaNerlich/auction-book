import { useEffect, useRef } from "react";
import Chart from "chart.js/auto";
import { stamp } from "./format.js";
import { useTheme } from "./ui.jsx";

function cssVar(name, fallback) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function themeColors() {
  return {
    gold: cssVar("--chart-gold", "#d4a24a"),
    qty: cssVar("--chart-qty", "#5eb8c9"),
    grid: cssVar("--chart-grid", "rgba(200,220,230,0.1)"),
    tick: cssVar("--chart-tick", "#8fa8b3"),
  };
}

function resolveColor(color, colors) {
  if (!color || color.startsWith("var(")) {
    const match = color?.match(/var\((--[\w-]+)\)/);
    if (match) return cssVar(match[1], colors.gold);
    return colors.gold;
  }
  return color;
}

function options(colors, extra) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { labels: { color: colors.tick, boxWidth: 12 } } },
    scales: {
      x: { ticks: { color: colors.tick, maxTicksLimit: 8 }, grid: { color: colors.grid } },
      y: { ticks: { color: colors.gold }, grid: { color: colors.grid } },
      ...extra,
    },
  };
}

export function PriceChart({ series, height = 260 }) {
  const ref = useRef(null);
  const theme = useTheme();
  useEffect(() => {
    if (!ref.current || !series) return undefined;
    const colors = themeColors();
    const chart = new Chart(ref.current, {
      type: "line",
      data: {
        labels: series.p.map((_, i) => stamp(series.t0 + i * series.step)),
        datasets: [
          {
            label: "Gold",
            data: series.p.map((value) => (value == null ? null : value / 10000)),
            borderColor: colors.gold,
            pointRadius: 0,
            tension: 0.15,
            spanGaps: false,
            yAxisID: "y",
          },
          {
            label: "Listed",
            data: series.q,
            borderColor: colors.qty,
            pointRadius: 0,
            tension: 0.15,
            spanGaps: false,
            yAxisID: "y1",
          },
        ],
      },
      options: options(colors, {
        y1: { position: "right", ticks: { color: colors.qty }, grid: { display: false } },
      }),
    });
    return () => chart.destroy();
  }, [series, theme]);
  return (
    <div style={{ height }}>
      <canvas ref={ref} />
    </div>
  );
}

export function LineChart({ labels, data, label = "Value", height = 240 }) {
  const ref = useRef(null);
  const theme = useTheme();
  useEffect(() => {
    if (!ref.current) return undefined;
    const colors = themeColors();
    const chart = new Chart(ref.current, {
      type: "line",
      data: {
        labels,
        datasets: [{ label, data, borderColor: colors.gold, pointRadius: 0, tension: 0.15 }],
      },
      options: options(colors),
    });
    return () => chart.destroy();
  }, [labels, data, label, theme]);
  return (
    <div style={{ height }}>
      <canvas ref={ref} />
    </div>
  );
}

export function BarChart({ labels, data, color, height = 220 }) {
  const ref = useRef(null);
  const theme = useTheme();
  useEffect(() => {
    if (!ref.current) return undefined;
    const colors = themeColors();
    const fill = resolveColor(color, colors);
    const chart = new Chart(ref.current, {
      type: "bar",
      data: { labels, datasets: [{ data, backgroundColor: fill, borderWidth: 0 }] },
      options: { ...options(colors), plugins: { legend: { display: false } } },
    });
    return () => chart.destroy();
  }, [labels, data, color, theme]);
  return (
    <div style={{ height }}>
      <canvas ref={ref} />
    </div>
  );
}
