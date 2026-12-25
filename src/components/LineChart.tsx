"use client";

import React from "react";

export interface ChartSeries {
  name: string;
  color: string;
  values: (number | null)[];
  dashed?: boolean;
  axis?: "left" | "right";
}

export interface ChartMarker {
  time: number;
  label: string;
  color?: string;
}

interface LineChartProps {
  times: number[];
  series: ChartSeries[];
  height?: number;
  unit?: string;
  timeMode?: "hm" | "dm";
  ariaLabel?: string;
  /** Optional vertical markers (for example an observed onset). */
  markers?: ChartMarker[];
  /** Number of intervals on the time axis (default 6). Lower values avoid label overlap. */
  xTicks?: number;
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
  markers,
  xTicks = 6,
}: LineChartProps) {
  const finite = series.flatMap((s) => s.values.filter((v): v is number => v !== null && Number.isFinite(v)));
  if (times.length === 0 || finite.length === 0) {
    return <div className="chart-empty">Keine Daten für die Darstellung verfügbar.</div>;
  }

  const leftSeries = series.filter((s) => s.axis !== "right");
  const rightSeries = series.filter((s) => s.axis === "right");
  const hasRight = rightSeries.length > 0;
  const ml = 82;
  const mr = hasRight ? 64 : 16;
  const mt = 14;
  const mb = 30;
  const plotW = W - ml - mr;
  const plotH = height - mt - mb;

  const scaleFor = (list: ChartSeries[]) => {
    const vals = list.flatMap((s) => s.values.filter((v): v is number => v !== null && Number.isFinite(v)));
    const src = vals.length > 0 ? vals : finite;
    let lo = Math.min(...src);
    let hi = Math.max(...src);
    if (lo === hi) {
      lo -= 1;
      hi += 1;
    }
    const pad = (hi - lo) * 0.08;
    lo -= pad;
    hi += pad;
    return { min: lo, max: hi };
  };

  const leftScale = scaleFor(leftSeries);
  const rightScale = scaleFor(rightSeries);
  const leftColor = leftSeries[0]?.color ?? "var(--muted)";
  const rightColor = rightSeries[0]?.color ?? "var(--muted)";
  const tMin = times[0];
  const tMax = times[times.length - 1];

  const x = (t: number) => ml + ((t - tMin) / Math.max(1, tMax - tMin)) * plotW;
  const yOn = (v: number, sc: { min: number; max: number }) => mt + ((sc.max - v) / (sc.max - sc.min)) * plotH;

  const yTicks = 5;
  const xIntervals = Math.max(1, Math.min(12, Math.round(xTicks)));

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
          const v = leftScale.min + ((leftScale.max - leftScale.min) * i) / yTicks;
          const yy = yOn(v, leftScale);
          return (
            <g key={`y${i}`}>
              <line x1={ml} x2={W - mr} y1={yy} y2={yy} className="grid" />
              <text
                x={ml - 8}
                y={yy + 4}
                textAnchor="end"
                className="axis-label"
                style={hasRight ? { fill: leftColor } : undefined}
              >
                {Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1)}
              </text>
            </g>
          );
        })}
        {hasRight
          ? Array.from({ length: yTicks + 1 }, (_, i) => {
              const v = rightScale.min + ((rightScale.max - rightScale.min) * i) / yTicks;
              const yy = yOn(v, rightScale);
              return (
                <text
                  key={`yr${i}`}
                  x={W - mr + 8}
                  y={yy + 4}
                  textAnchor="start"
                  className="axis-label"
                  style={{ fill: rightColor }}
                >
                  {Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1)}
                </text>
              );
            })
          : null}
        {leftScale.min < 0 && leftScale.max > 0 ? (
          <line x1={ml} x2={W - mr} y1={yOn(0, leftScale)} y2={yOn(0, leftScale)} className="zero-line" />
        ) : null}
        {hasRight && rightScale.min < 0 && rightScale.max > 0 ? (
          <line
            x1={ml}
            x2={W - mr}
            y1={yOn(0, rightScale)}
            y2={yOn(0, rightScale)}
            className="zero-line"
            opacity={0.55}
          />
        ) : null}
        {Array.from({ length: xIntervals + 1 }, (_, i) => {
          const t = tMin + ((tMax - tMin) * i) / xIntervals;
          const xx = x(t);
          return (
            <g key={`x${i}`}>
              <line x1={xx} x2={xx} y1={mt} y2={height - mb} className="grid" />
              <text
                x={xx}
                y={height - 9}
                textAnchor={i === 0 ? "start" : i === xIntervals ? "end" : "middle"}
                className="axis-label axis-x"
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
            const py = yOn(v, s.axis === "right" ? rightScale : leftScale);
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
        {markers?.map((marker, index) => {
          if (!Number.isFinite(marker.time) || marker.time < tMin || marker.time > tMax) {
            return null;
          }
          const xx = x(marker.time);
          // Conservative label width so the marker label stays inside the plot even with
          // larger axis text on narrow screens.
          const labelSpace = marker.label.length * 14 + 8;
          const anchorEnd = xx + labelSpace > W - mr;
          return (
            <g key={`marker-${index}`}>
              <line
                x1={xx}
                x2={xx}
                y1={mt}
                y2={height - mb}
                stroke={marker.color ?? "var(--text)"}
                strokeWidth={1}
                strokeDasharray="4 4"
                opacity={0.78}
              />
              <text
                x={anchorEnd ? xx - 4 : xx + 4}
                y={mt + 12}
                textAnchor={anchorEnd ? "end" : "start"}
                className="axis-label axis-marker"
                style={{ fill: marker.color ?? "var(--text)" }}
              >
                {marker.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
