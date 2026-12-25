"use client";

import type { OnsetHorizon, OnsetModelName } from "@/lib/substorm-onset-features";
import type { OnsetHistoryResult } from "@/lib/substorm-onset-history";

interface SeriesStyle {
  model: OnsetModelName;
  horizon: OnsetHorizon;
  label: string;
  color: string;
  dashed: boolean;
}

const SERIES_STYLE: SeriesStyle[] = [
  { model: "lightgbm", horizon: 15, label: "LightGBM 15 min", color: "var(--accent)", dashed: false },
  { model: "xgboost", horizon: 15, label: "XGBoost 15 min", color: "var(--accent)", dashed: true },
  { model: "lightgbm", horizon: 30, label: "LightGBM 30 min", color: "var(--warn)", dashed: false },
  { model: "xgboost", horizon: 30, label: "XGBoost 30 min", color: "var(--warn)", dashed: true },
  { model: "lightgbm", horizon: 60, label: "LightGBM 60 min", color: "var(--bad)", dashed: false },
  { model: "xgboost", horizon: 60, label: "XGBoost 60 min", color: "var(--bad)", dashed: true },
];

const W = 920;
const H = 300;
const ML = 66;
const MR = 18;
const MT = 16;
const MB = 36;

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function hmUtc(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

function tickLabel(ms: number, index: number, lastIndex: number): string {
  const d = new Date(ms);
  const hm = `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
  if (index === 0 || index === lastIndex) {
    return `${pad2(d.getUTCDate())}.${pad2(d.getUTCMonth() + 1)}. ${hm}`;
  }
  return hm;
}

/**
 * Inline SVG chart of the retrospective 24 h onset probability history.
 * Six series: LightGBM solid, XGBoost dashed; one color per horizon (15/30/60 min).
 * Missing points (`null`) break the line; nothing is interpolated or drawn as 0.
 */
export default function OnsetHistoryChart({ history }: { history: OnsetHistoryResult }) {
  const finiteValues = SERIES_STYLE.flatMap((series) =>
    history.probabilities[series.model][series.horizon].filter(
      (value): value is number => value !== null && Number.isFinite(value),
    ),
  );
  if (finiteValues.length === 0 || history.times.length === 0) {
    return (
      <div className="chart-empty">
        Keine gültigen Verlaufspunkte für die Darstellung verfügbar.
      </div>
    );
  }

  const maxValue = Math.max(...finiteValues);
  // Round the upper limit up to a multiple of 20 % so the grid ticks stay whole percentages.
  const yMaxPct = Math.min(100, Math.max(20, Math.ceil((maxValue * 100 - 1e-9) / 20) * 20));
  const yMax = yMaxPct / 100;
  const plotW = W - ML - MR;
  const plotH = H - MT - MB;
  const tMin = history.fromMs;
  const tMax = history.toMs;
  const x = (t: number) => ML + ((t - tMin) / Math.max(1, tMax - tMin)) * plotW;
  const y = (v: number) => MT + ((yMax - v) / yMax) * plotH;

  const yTicks = 4;
  const xTicks = 4;
  const xTickValues = Array.from({ length: xTicks + 1 }, (_, i) => tMin + ((tMax - tMin) * i) / xTicks);
  const ariaLabel = `Verlauf der Onset-Wahrscheinlichkeiten der letzten ${history.hours} Stunden in UTC (LightGBM und XGBoost, 15, 30 und 60 Minuten)`;

  return (
    <div className="chart-wrap onset-history-chart">
      <div className="chart-legend onset-history-legend">
        {SERIES_STYLE.map((series) => (
          <span className="legend-item" key={series.label}>
            <span
              className="onset-history-swatch"
              style={{
                borderTopColor: series.color,
                borderTopStyle: series.dashed ? "dashed" : "solid",
              }}
            />
            {series.label}
          </span>
        ))}
        <span className="legend-unit">UTC · Wahrscheinlichkeit in %</span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="chart-svg"
        role="img"
        aria-label={ariaLabel}
      >
        <title>{ariaLabel}</title>
        {Array.from({ length: yTicks + 1 }, (_, i) => {
          const pct = (yMaxPct * i) / yTicks;
          const yy = y(pct / 100);
          return (
            <g key={`y${i}`}>
              <line x1={ML} x2={W - MR} y1={yy} y2={yy} className="grid" />
              <text x={ML - 8} y={yy + 4} textAnchor="end" className="axis-label">
                {pct.toLocaleString("de-DE")} %
              </text>
            </g>
          );
        })}
        {xTickValues.map((t, i) => {
          const xx = x(t);
          return (
            <g key={`x${i}`}>
              <line x1={xx} x2={xx} y1={MT} y2={H - MB} className="grid" />
              <text
                x={xx}
                y={H - 9}
                textAnchor={i === 0 ? "start" : i === xTicks ? "end" : "middle"}
                className="axis-label"
              >
                {tickLabel(t, i, xTicks)}
              </text>
            </g>
          );
        })}
        {SERIES_STYLE.map((series) => {
          const values = history.probabilities[series.model][series.horizon];
          let d = "";
          let pen = false;
          for (let i = 0; i < history.times.length && i < values.length; i++) {
            const v = values[i];
            if (v === null || !Number.isFinite(v)) {
              pen = false;
              continue;
            }
            d += `${pen ? "L" : "M"}${x(history.times[i]).toFixed(1)},${y(v).toFixed(1)}`;
            pen = true;
          }
          if (!d) return null;
          return (
            <path
              key={series.label}
              data-onset-history-series={`${series.model}-${series.horizon}`}
              d={d}
              fill="none"
              stroke={series.color}
              strokeWidth={series.dashed ? 1.4 : 1.8}
              strokeDasharray={series.dashed ? "5 4" : undefined}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          );
        })}
      </svg>
    </div>
  );
}
