"use client";

import React from "react";

export interface ChartSeries {
  name: string;
  color: string;
  values: (number | null)[];
  dashed?: boolean;
}

interface LineChartProps {
  times: number[];
  series: ChartSeries[];
  height?: number;
  unit?: string;
  timeMode?: "hm" | "dm";
  ariaLabel?: string;
}

const W = 920;

function formatTick(t: number, mode: "hm" | "dm"): string {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, "0");
  if (mode === "hm") return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
  return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

export default function LineChart({
  times,
  series,
  height = 280,
  unit = "",
  timeMode = "hm",
  ariaLabel,
}: LineChartProps) {
  const finite = series.flatMap((s) => s.values.filter((v): v is number => v !== null && Number.isFinite(v)));
  if (times.length === 0 || finite.length === 0) {
    return <div className="chart-empty">Keine Daten für die Darstellung verfügbar.</div>;
  }

  const ml = 58;
  const mr = 16;
  const mt = 14;
  const mb = 30;
  const plotW = W - ml - mr;
  const plotH = height - mt - mb;

  let yMin = Math.min(...finite);
  let yMax = Math.max(...finite);
  if (yMin === yMax) {
    yMin -= 1;
    yMax += 1;
  }
  const pad = (yMax - yMin) * 0.08;
  yMin -= pad;
  yMax += pad;
  if (yMin < 0 && yMax > 0) {
    // keep zero visible
  }
  const tMin = times[0];
  const tMax = times[times.length - 1];

  const x = (t: number) => ml + ((t - tMin) / Math.max(1, tMax - tMin)) * plotW;
  const y = (v: number) => mt + ((yMax - v) / (yMax - yMin)) * plotH;

  const yTicks = 5;
  const xTicks = 6;

  return (
    <div className="chart-wrap">
      <div className="chart-legend">
        {series.map((s) => (
          <span className="legend-item" key={s.name}>
            <span
              className="legend-swatch"
              style={{
                background: s.dashed ? "transparent" : s.color,
                borderTop: s.dashed ? `2px dashed ${s.color}` : undefined,
              }}
            />
            {s.name}
          </span>
        ))}
        {unit ? <span className="legend-unit">Einheit: {unit}</span> : null}
      </div>
      <svg
        viewBox={`0 0 ${W} ${height}`}
        className="chart-svg"
        role="img"
        aria-label={ariaLabel ?? "Diagramm"}
        preserveAspectRatio="none"
      >
        {Array.from({ length: yTicks + 1 }, (_, i) => {
          const v = yMin + ((yMax - yMin) * i) / yTicks;
          const yy = y(v);
          return (
            <g key={`y${i}`}>
              <line x1={ml} x2={W - mr} y1={yy} y2={yy} className="grid" />
              <text x={ml - 8} y={yy + 4} textAnchor="end" className="axis-label">
                {Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1)}
              </text>
            </g>
          );
        })}
        {yMin < 0 && yMax > 0 ? (
          <line x1={ml} x2={W - mr} y1={y(0)} y2={y(0)} className="zero-line" />
        ) : null}
        {Array.from({ length: xTicks + 1 }, (_, i) => {
          const t = tMin + ((tMax - tMin) * i) / xTicks;
          const xx = x(t);
          return (
            <g key={`x${i}`}>
              <line x1={xx} x2={xx} y1={mt} y2={height - mb} className="grid" />
              <text
                x={xx}
                y={height - 9}
                textAnchor={i === 0 ? "start" : i === xTicks ? "end" : "middle"}
                className="axis-label"
              >
                {formatTick(t, timeMode)}
              </text>
            </g>
          );
        })}
        {series.map((s) => {
          let d = "";
          let pen = false;
          for (let i = 0; i < s.values.length && i < times.length; i++) {
            const v = s.values[i];
            if (v === null || !Number.isFinite(v)) {
              pen = false;
              continue;
            }
            const px = x(times[i]);
            const py = y(v);
            d += `${pen ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`;
            pen = true;
          }
          return (
            <path
              key={s.name}
              d={d}
              fill="none"
              stroke={s.color}
              strokeWidth={1.6}
              strokeDasharray={s.dashed ? "6 4" : undefined}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          );
        })}
      </svg>
    </div>
  );
}
