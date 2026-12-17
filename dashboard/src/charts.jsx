import { useEffect, useRef } from "react";
import Chart from "chart.js/auto";
import { stamp } from "./format.js";

const GOLD = "#e4b15a";
const QTY = "#6eb0d4";
const GRID = "rgba(255,255,255,0.08)";
const TICK = "#c8c6c4";

function options(extra) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { labels: { color: TICK, boxWidth: 12 } } },
    scales: {
      x: { ticks: { color: TICK, maxTicksLimit: 8 }, grid: { color: GRID } },
      y: { ticks: { color: GOLD }, grid: { color: GRID } },
      ...extra,
    },
  };
}

export function PriceChart({ series, height = 260 }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!ref.current || !series) return undefined;
    const chart = new Chart(ref.current, {
      type: "line",
      data: {
        labels: series.p.map((_, i) => stamp(series.t0 + i * series.step)),
        datasets: [
          {
            label: "Gold",
            data: series.p.map((value) => (value == null ? null : value / 10000)),
            borderColor: GOLD,
            pointRadius: 0,
            tension: 0.15,
            spanGaps: false,
            yAxisID: "y",
          },
          {
            label: "Listed",
            data: series.q,
            borderColor: QTY,
            pointRadius: 0,
            tension: 0.15,
            spanGaps: false,
            yAxisID: "y1",
          },
        ],
      },
      options: options({
        y1: { position: "right", ticks: { color: QTY }, grid: { display: false } },
      }),
    });
    return () => chart.destroy();
  }, [series]);
  return (
    <div style={{ height }}>
      <canvas ref={ref} />
    </div>
  );
}

export function LineChart({ labels, data, label = "Value", height = 240 }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!ref.current) return undefined;
    const chart = new Chart(ref.current, {
      type: "line",
      data: {
        labels,
        datasets: [{ label, data, borderColor: GOLD, pointRadius: 0, tension: 0.15 }],
      },
      options: options(),
    });
    return () => chart.destroy();
  }, [labels, data, label]);
  return (
    <div style={{ height }}>
      <canvas ref={ref} />
    </div>
  );
}

export function BarChart({ labels, data, color = GOLD, height = 220 }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!ref.current) return undefined;
    const chart = new Chart(ref.current, {
      type: "bar",
      data: { labels, datasets: [{ data, backgroundColor: color, borderWidth: 0 }] },
      options: { ...options(), plugins: { legend: { display: false } } },
    });
    return () => chart.destroy();
  }, [labels, data, color]);
  return (
    <div style={{ height }}>
      <canvas ref={ref} />
    </div>
  );
}
