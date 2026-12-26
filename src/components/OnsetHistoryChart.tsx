"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import MaterialIcon from "@/components/MaterialIcon";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";
import {
  ONSET_HORIZONS,
  type OnsetHorizon,
} from "@/lib/substorm-onset-features";
import {
  ONSET_HORIZON_COLORS,
  gapReasonText,
  visibleModels,
  type OnsetChartView,
  type OnsetModelMode,
  type OnsetSeriesPoint,
} from "@/lib/substorm-onset-series";

interface Props {
  view: OnsetChartView;
  horizons: readonly OnsetHorizon[];
  modelMode: OnsetModelMode;
  showThresholds: boolean;
  /** Lower 5%-alarm-budget threshold per horizon (provisional). */
  thresholds: Record<OnsetHorizon, number> | null;
  baseRates: Record<OnsetHorizon, number>;
  observedOnsetsMs: readonly number[];
}

const MINUTE_MS = 60_000;

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function dateShort(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getUTCDate())}.${pad2(d.getUTCMonth() + 1)}.`;
}

function hm(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

function fmtDateTime(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getUTCDate())}.${pad2(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${hm(ms)} UTC`;
}

function fmtDateTick(ms: number): string {
  return `${dateShort(ms)} ${hm(ms)} UTC`;
}

function fmtPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "–";
  return `${(value * 100).toFixed(1).replace(".", ",")} %`;
}

function fmtWholePct(value: number): string {
  return `${(value * 100).toFixed(0)} %`;
}

function tickLabel(ms: number, index: number, lastIndex: number, spanMs: number): string {
  if (spanMs <= 36 * 3_600_000) {
    return index === 0 || index === lastIndex ? `${dateShort(ms)} ${hm(ms)}` : hm(ms);
  }
  return dateShort(ms);
}

function useIsNarrow(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 720px)");
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return narrow;
}

interface LineSegment {
  points: Array<{ t: number; value: number }>;
  isolated: boolean;
}

function buildSeriesSegments(
  points: readonly OnsetSeriesPoint[],
  horizon: OnsetHorizon,
  model: "lightgbm" | "xgboost",
  maxGapMs: number | null,
): LineSegment[] {
  const segments: LineSegment[] = [];
  let current: Array<{ t: number; value: number }> = [];
  let prevT: number | null = null;
  const flush = () => {
    if (current.length > 0) {
      segments.push({ points: current, isolated: current.length === 1 });
      current = [];
    }
  };
  for (const point of points) {
    const raw = point.probabilities[model][horizon];
    if (raw === null || !Number.isFinite(raw)) {
      flush();
      prevT = null;
      continue;
    }
    if (maxGapMs !== null && prevT !== null && point.t - prevT > maxGapMs) flush();
    current.push({ t: point.t, value: raw });
    prevT = point.t;
  }
  flush();
  return segments;
}

interface BandSegment {
  points: Array<{ t: number; low: number; high: number }>;
}

function buildBandSegments(
  points: readonly OnsetSeriesPoint[],
  horizon: OnsetHorizon,
  maxGapMs: number | null,
): BandSegment[] {
  const segments: BandSegment[] = [];
  let current: Array<{ t: number; low: number; high: number }> = [];
  let prevT: number | null = null;
  const flush = () => {
    if (current.length >= 2) segments.push({ points: current });
    current = [];
  };
  for (const point of points) {
    const l = point.probabilities.lightgbm[horizon];
    const x = point.probabilities.xgboost[horizon];
    if (l === null || x === null || !Number.isFinite(l) || !Number.isFinite(x)) {
      flush();
      prevT = null;
      continue;
    }
    if (maxGapMs !== null && prevT !== null && point.t - prevT > maxGapMs) flush();
    current.push({ t: point.t, low: Math.min(l, x), high: Math.max(l, x) });
    prevT = point.t;
  }
  flush();
  return segments;
}

/**
 * Touch- and mouse-friendly SVG chart for reconstructed and archived Onset histories.
 * Supports 1–3 active horizons, one or both models, provisional threshold lines, model
 * spread bands, source bands, confirmed AL-onset markers and a crosshair tooltip.
 * Missing values break lines; nothing is interpolated or drawn as 0.
 */
export default function OnsetHistoryChart({
  view,
  horizons,
  modelMode,
  showThresholds,
  thresholds,
  baseRates,
  observedOnsetsMs,
}: Props) {
  const narrow = useIsNarrow();
  const points = view.points;
  const models = visibleModels(modelMode);
  const activeHorizons = useMemo(
    () => ONSET_HORIZONS.filter((h) => horizons.includes(h)),
    [horizons],
  );

  const W = narrow ? 480 : 920;
  const H = narrow ? 320 : 340;
  const ML = narrow ? 54 : 58;
  const MR = narrow ? 12 : 16;
  const MT = narrow ? 20 : 18;
  const MB = narrow ? 38 : 36;
  const plotW = W - ML - MR;
  const plotH = H - MT - MB;

  const finiteValues = useMemo(() => {
    const out: number[] = [];
    for (const point of points) {
      for (const model of models) {
        for (const horizon of activeHorizons) {
          const value = point.probabilities[model][horizon];
          if (value !== null && Number.isFinite(value)) out.push(value);
        }
      }
    }
    return out;
  }, [points, models, activeHorizons]);

  const thresholdValues = useMemo(() => {
    if (!showThresholds || !thresholds) return [];
    return activeHorizons
      .map((h) => thresholds[h])
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  }, [showThresholds, thresholds, activeHorizons]);

  const [selected, setSelected] = useState<number | null>(null);
  const [pinned, setPinned] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    setSelected(null);
    setPinned(false);
  }, [view.mode, view.fromMs, view.toMs, view.points.length, horizons, modelMode]);

  const nearestIndex = useCallback(
    (timeMs: number): number | null => {
      if (points.length === 0) return null;
      let lo = 0;
      let hi = points.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (points[mid].t <= timeMs) lo = mid;
        else hi = mid;
      }
      return Math.abs(points[lo].t - timeMs) <= Math.abs(points[hi].t - timeMs) ? lo : hi;
    },
    [points],
  );

  if (points.length === 0 || finiteValues.length === 0) {
    return (
      <div className="chart-empty" data-onset-history-chart="empty">
        Keine gültigen Punkte für die gewählten Horizonte und Modelle verfügbar.
      </div>
    );
  }

  let maxValue = Math.max(...finiteValues);
  if (thresholdValues.length > 0) maxValue = Math.max(maxValue, ...thresholdValues);
  const yMaxPct = Math.min(
    100,
    Math.max(20, Math.ceil((maxValue * 100 - 1e-9) / 20) * 20),
  );
  const yMax = yMaxPct / 100;
  const tMin = view.fromMs;
  const tMax = view.toMs;
  const x = (t: number) => ML + ((t - tMin) / Math.max(1, tMax - tMin)) * plotW;
  const y = (v: number) => MT + ((yMax - v) / yMax) * plotH;
  const spanMs = tMax - tMin;

  const yTicks = 4;
  const xTicks = narrow ? 2 : 4;
  const xTickValues = Array.from(
    { length: xTicks + 1 },
    (_, i) => tMin + ((tMax - tMin) * i) / xTicks,
  );
  const axisFont = narrow ? 17 : 13;
  const smallFont = narrow ? 14 : 11.5;
  const strokeWidth = narrow ? 2.6 : 2.2;

  const pointsInView = observedOnsetsMs.filter((t) => t >= tMin && t <= tMax);
  const drawOutcomeMarkers = pointsInView.length > 0 && pointsInView.length <= 80;

  const chooseIndex = (clientX: number): number | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const svgX = ((clientX - rect.left) / rect.width) * W;
    const ratio = Math.min(1, Math.max(0, (svgX - ML) / plotW));
    return nearestIndex(tMin + ratio * (tMax - tMin));
  };

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    const index = chooseIndex(event.clientX);
    if (index === null) return;
    setSelected(index);
    if (event.pointerType !== "mouse") setPinned(true);
  };
  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.pointerType === "mouse") {
      setSelected(chooseIndex(event.clientX));
    } else if (pinned) {
      const index = chooseIndex(event.clientX);
      if (index !== null) setSelected(index);
    }
  };
  const onPointerLeave = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.pointerType === "mouse" && !pinned) setSelected(null);
  };
  const onKeyDown = (event: ReactKeyboardEvent<SVGSVGElement>) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      setPinned(true);
      setSelected((previous) => {
        const base = previous ?? points.length - 1;
        const next = event.key === "ArrowRight" ? base + 1 : base - 1;
        return Math.min(points.length - 1, Math.max(0, next));
      });
    } else if (event.key === "Home") {
      event.preventDefault();
      setPinned(true);
      setSelected(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setPinned(true);
      setSelected(points.length - 1);
    } else if (event.key === "Escape") {
      setSelected(null);
      setPinned(false);
    }
  };

  const selectedPoint =
    selected !== null && selected >= 0 && selected < points.length
      ? points[selected]
      : null;
  const selectedX = selectedPoint ? x(selectedPoint.t) : null;
  const closeTooltip = () => {
    setSelected(null);
    setPinned(false);
  };

  const ariaLabel = `Verlauf der Onset-Wahrscheinlichkeiten (${view.mode === "archive" ? "Archiv" : "Rückblick"}), ${fmtDateTick(tMin)} bis ${fmtDateTick(tMax)}. ${
    modelMode === "both" ? "LightGBM durchgezogen, XGBoost gestrichelt" : modelMode === "lightgbm" ? "LightGBM" : "XGBoost"
  }, Horizonte ${activeHorizons.join(", ")} Minuten. Mit Pfeiltasten oder Zeiger Werte abfragen.`;

  const nearestObservedOnset =
    selectedPoint !== null
      ? pointsInView.find((t) => Math.abs(t - selectedPoint.t) <= 5 * MINUTE_MS) ?? null
      : null;

  return (
    <div className="chart-wrap onset-history-chart">
      <div className="onset-chart-key" aria-hidden="true">
        {modelMode !== "xgboost" ? (
          <span className="legend-item">
            <span className="onset-direction-swatch onset-direction-solid" />
            LightGBM
          </span>
        ) : null}
        {modelMode !== "lightgbm" ? (
          <span className="legend-item">
            <span className="onset-direction-swatch onset-direction-dashed" />
            XGBoost
          </span>
        ) : null}
        {showThresholds && thresholds ? (
          <span className="legend-item">
            <span className="onset-direction-swatch onset-direction-dotted" />
            Schwelle (vorläufig)
          </span>
        ) : null}
        {drawOutcomeMarkers ? (
          <span className="legend-item">
            <span className="onset-outcome-swatch" />
            AL-Onset (bestätigt)
          </span>
        ) : null}
        <span className="legend-unit">UTC · Wahrscheinlichkeit in %</span>
      </div>

      <div className="onset-chart-shell">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="chart-svg onset-chart-svg"
          role="img"
          aria-label={ariaLabel}
          tabIndex={0}
          data-onset-history-chart={view.mode}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerLeave={onPointerLeave}
          onKeyDown={onKeyDown}
        >
          <title>{ariaLabel}</title>

          {/* Y grid and labels */}
          {Array.from({ length: yTicks + 1 }, (_, i) => {
            const pct = (yMaxPct * i) / yTicks;
            const yy = y(pct / 100);
            return (
              <g key={`y${i}`}>
                <line x1={ML} x2={W - MR} y1={yy} y2={yy} className="grid" />
                <text
                  x={ML - 6}
                  y={yy + axisFont * 0.32}
                  textAnchor="end"
                  className="axis-label"
                  style={{ fontSize: axisFont }}
                >
                  {pct.toLocaleString("de-DE")} %
                </text>
              </g>
            );
          })}

          {/* X grid and labels */}
          {xTickValues.map((t, i) => {
            const xx = x(t);
            return (
              <g key={`x${i}`}>
                <line x1={xx} x2={xx} y1={MT} y2={H - MB} className="grid" />
                <text
                  x={xx}
                  y={H - MB + axisFont + 8}
                  textAnchor={i === 0 ? "start" : i === xTicks ? "end" : "middle"}
                  className="axis-label"
                  style={{ fontSize: axisFont }}
                >
                  {tickLabel(t, i, xTicks, spanMs)}
                </text>
              </g>
            );
          })}

          {/* Source band (only when archive contains more than one source segment) */}
          {view.mode === "archive" && view.sourceSegments.length > 1
            ? view.sourceSegments.map((segment, index) => {
                const x0 = x(Math.max(tMin, segment.fromMs));
                const x1 = x(Math.min(tMax, segment.toMs));
                const width = Math.max(2, x1 - x0);
                return (
                  <rect
                    key={`src-${index}-${segment.source}`}
                    x={x0}
                    y={MT}
                    width={width}
                    height={narrow ? 4 : 3}
                    rx={1}
                    fill={
                      segment.source === "SOLAR1"
                        ? "var(--accent)"
                        : segment.source === "ACE"
                          ? "var(--violet)"
                          : "var(--muted)"
                    }
                    opacity={0.75}
                    data-onset-source-band={segment.source}
                  />
                );
              })
            : null}

          {/* Threshold lines */}
          {showThresholds && thresholds
            ? activeHorizons.map((horizon) => {
                const threshold = thresholds[horizon];
                if (typeof threshold !== "number" || !Number.isFinite(threshold)) return null;
                const yy = y(threshold);
                return (
                  <line
                    key={`thr-${horizon}`}
                    x1={ML}
                    x2={W - MR}
                    y1={yy}
                    y2={yy}
                    stroke={ONSET_HORIZON_COLORS[horizon]}
                    strokeWidth={1}
                    strokeDasharray="2 4"
                    opacity={0.65}
                    data-onset-threshold-line={horizon}
                  />
                );
              })
            : null}

          {/* Model spread bands (both models only) */}
          {modelMode === "both"
            ? activeHorizons.map((horizon) => {
                const segments = buildBandSegments(points, horizon, view.maxGapMs);
                if (segments.length === 0) return null;
                let d = "";
                for (const segment of segments) {
                  const upper = segment.points.map(
                    (p) => `${x(p.t).toFixed(1)},${y(p.high).toFixed(1)}`,
                  );
                  const lower = [...segment.points]
                    .reverse()
                    .map((p) => `${x(p.t).toFixed(1)},${y(p.low).toFixed(1)}`);
                  d += `M${upper.join("L")}L${lower.join("L")}Z`;
                }
                return (
                  <path
                    key={`band-${horizon}`}
                    data-onset-history-band={horizon}
                    d={d}
                    fill={ONSET_HORIZON_COLORS[horizon]}
                    fillOpacity={0.12}
                    stroke="none"
                  />
                );
              })
            : null}

          {/* Series lines and isolated/early archive points */}
          {activeHorizons.flatMap((horizon) =>
            models.flatMap((model) => {
              const segments = buildSeriesSegments(points, horizon, model, view.maxGapMs);
              const dashed = model === "xgboost";
              const color = ONSET_HORIZON_COLORS[horizon];
              const elements: ReactNode[] = [];
              let line = "";
              const circles: Array<{ t: number; value: number }> = [];
              for (const segment of segments) {
                if (segment.points.length === 1) {
                  circles.push(segment.points[0]);
                  continue;
                }
                segment.points.forEach((p, idx) => {
                  const px = x(p.t).toFixed(1);
                  const py = y(p.value).toFixed(1);
                  line += `${idx === 0 ? "M" : "L"}${px},${py}`;
                  if (view.mode === "archive" && points.length <= 12) circles.push(p);
                });
              }
              if (line) {
                elements.push(
                  <path
                    key={`line-${model}-${horizon}`}
                    data-onset-history-series={`${model}-${horizon}`}
                    d={line}
                    fill="none"
                    stroke={color}
                    strokeWidth={dashed ? strokeWidth * 0.8 : strokeWidth}
                    strokeDasharray={dashed ? "6 4" : undefined}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />,
                );
              }
              if (circles.length > 0) {
                elements.push(
                  <g key={`dots-${model}-${horizon}`}>
                    {circles.map((p, idx) => (
                      <circle
                        key={idx}
                        cx={x(p.t).toFixed(1)}
                        cy={y(p.value).toFixed(1)}
                        r={narrow ? 2.6 : 2.2}
                        fill={color}
                        stroke="#0e1528"
                        strokeWidth={1}
                        data-onset-history-dot={`${model}-${horizon}`}
                      />
                    ))}
                  </g>,
                );
              }
              return elements;
            }),
          )}

          {/* Confirmed AL onsets (only if not too dense for the visible window) */}
          {drawOutcomeMarkers
            ? pointsInView.map((t) => {
                const xx = x(t);
                return (
                  <g key={`onset-${t}`} data-onset-outcome={new Date(t).toISOString()}>
                    <line
                      x1={xx}
                      x2={xx}
                      y1={MT + 4}
                      y2={H - MB}
                      className="onset-outcome-line"
                      strokeWidth={1}
                    />
                    <path
                      d={`M${xx - 4},${MT + 4} L${xx + 4},${MT + 4} L${xx},${MT + 10} Z`}
                      fill="var(--text)"
                      opacity={0.8}
                    />
                  </g>
                );
              })
            : null}

          {/* Crosshair and selected values */}
          {selectedPoint && selectedX !== null ? (
            <g pointerEvents="none">
              <line
                x1={selectedX}
                x2={selectedX}
                y1={MT}
                y2={H - MB}
                className="onset-crosshair"
                strokeWidth={1.2}
              />
              {activeHorizons.flatMap((horizon) =>
                models.map((model) => {
                  const value = selectedPoint.probabilities[model][horizon];
                  if (value === null || !Number.isFinite(value)) return null;
                  return (
                    <circle
                      key={`sel-${model}-${horizon}`}
                      cx={selectedX}
                      cy={y(value)}
                      r={narrow ? 4 : 3.4}
                      fill={ONSET_HORIZON_COLORS[horizon]}
                      stroke="#0e1528"
                      strokeWidth={1.5}
                    />
                  );
                }),
              )}
            </g>
          ) : null}

          {/* Pointer capture overlay */}
          <rect
            x={ML}
            y={MT}
            width={plotW}
            height={plotH}
            fill="transparent"
            data-onset-chart-hit
            style={{ pointerEvents: "all" }}
          />
        </svg>

        {selectedPoint && selectedX !== null ? (
          <div
            className={`onset-chart-tooltip ${
              narrow
                ? "tooltip-mobile"
                : selectedX / W > 0.55
                  ? "tooltip-left"
                  : "tooltip-right"
            }`}
            style={
              narrow
                ? undefined
                : { left: `${Math.min(96, Math.max(4, (selectedX / W) * 100))}%` }
            }
            role="status"
            aria-live="polite"
            data-onset-tooltip
          >
            <div className="onset-tooltip-head">
              <strong>{fmtDateTime(selectedPoint.t)}</strong>
              <button
                type="button"
                className="icon-btn onset-tooltip-close"
                onClick={closeTooltip}
                aria-label="Werte schließen"
              >
                <MaterialIcon name="close" />
              </button>
            </div>
            <div className="onset-tooltip-meta">
              {view.mode === "archive" ? "Archivierte Ausgabe" : "Rückblick (neu berechnet)"}
              {selectedPoint.source ? ` · ${selectedPoint.source}` : ""}
              {selectedPoint.dataAgeMinutes !== null
                ? ` · Datenalter ${selectedPoint.dataAgeMinutes} min`
                : ""}
            </div>
            {selectedPoint.state === "ok" ? (
              <div className="onset-tooltip-rows">
                {activeHorizons.map((horizon) => {
                  const l = selectedPoint.probabilities.lightgbm[horizon];
                  const xg = selectedPoint.probabilities.xgboost[horizon];
                 return (
                    <div className="onset-tooltip-row" key={horizon}>
                      <span
                        className="onset-tooltip-horizon"
                        style={{ color: ONSET_HORIZON_COLORS[horizon] }}
                      >
                        {horizon} min
                      </span>
                      <span className="onset-tooltip-values">
                        {modelMode !== "xgboost" ? <span>L {fmtPct(l)}</span> : null}
                        {modelMode !== "lightgbm" ? <span>X {fmtPct(xg)}</span> : null}
                      </span>
                    </div>
                  );
                })}
                <div className="onset-tooltip-foot">
                  Typisch:{" "}
                  {activeHorizons
                    .map((h) => `${h} min ${fmtPct(baseRates[h])}`)
                    .join(" · ")}
                </div>
                {showThresholds && thresholds ? (
                  <div className="onset-tooltip-foot">
                    Schwelle (vorläufig):{" "}
                    {activeHorizons
                      .map((h) => `${h} min ${fmtWholePct(thresholds[h])}`)
                      .join(" · ")}
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="onset-tooltip-gap">
                <strong>Lücke:</strong> {gapReasonText(selectedPoint)}
              </div>
            )}
            {nearestObservedOnset !== null ? (
              <div className="onset-tooltip-foot onset-tooltip-onset">
                Bestätigter AL-Onset um {hm(nearestObservedOnset)} UTC
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      <p className="muted onset-chart-hint">
        Punkt antippen oder mit der Maus darüberfahren für Werte
        {narrow ? "." : "; mit den Pfeiltasten am Rechner durch die Punkte wechseln."}
      </p>
    </div>
  );
}
