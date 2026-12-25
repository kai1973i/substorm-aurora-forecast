/**
 * Unified chart series for reconstructed and archived Onset histories.
 *
 * The chart component consumes `OnsetChartView`; this module converts a reconstructed
 * `OnsetHistoryResult` or an `OnsetArchive` into that view, explains gaps and source
 * changes, and provides small summary helpers. Pure and deterministic.
 */
import {
  ONSET_HORIZONS,
  ONSET_MODEL_NAMES,
  type OnsetHorizon,
  type OnsetModelName,
} from "./substorm-onset-features.ts";
import {
  sliceOnsetHistory,
  type OnsetHistoryResult,
} from "./substorm-onset-history.ts";
import { ONSET_MAX_DATA_AGE_MINUTES, ONSET_MIN_COVERAGE } from "./substorm-onset.ts";
import {
  ONSET_ARCHIVE_SERIES,
  type OnsetArchive,
  type OnsetArchiveRecord,
  type OnsetArchiveStatusKind,
} from "./substorm-onset-archive.ts";

export const ONSET_ARCHIVE_MAX_GAP_MS = 45 * 60_000;
export const ONSET_ARCHIVE_WINDOWS = [1, 7, 30] as const;
export type OnsetArchiveDays = (typeof ONSET_ARCHIVE_WINDOWS)[number];
export const ONSET_RECONSTRUCTED_HOURS = [6, 12, 24] as const;
export type OnsetReconstructedHours = (typeof ONSET_RECONSTRUCTED_HOURS)[number];

export const ONSET_HORIZON_COLORS: Record<OnsetHorizon, string> = {
  15: "var(--accent)",
  30: "var(--warn)",
  60: "var(--bad)",
};

export type OnsetSeriesPointState =
  | "ok"
  | "no_history"
  | "incomplete"
  | "tail_gap"
  | "stale"
  | "data_error"
  | "model_error";

export interface OnsetSeriesQuality {
  rawCoverage120: number | null;
  imfValidFrac120: number | null;
  plasmaValidFrac120: number | null;
  tailGapMinutes: number | null;
}

export interface OnsetSeriesPoint {
  t: number;
  state: OnsetSeriesPointState;
  probabilities: Record<OnsetModelName, Record<OnsetHorizon, number | null>>;
  quality: OnsetSeriesQuality | null;
  source: string | null;
  dataAgeMinutes: number | null;
}

export interface OnsetSourceSegment {
  fromMs: number;
  toMs: number;
  source: string;
}

export interface OnsetChartView {
  mode: "archive" | "reconstructed";
  fromMs: number;
  toMs: number;
  points: OnsetSeriesPoint[];
  validPoints: number;
  totalPoints: number;
  /** Break lines between points when the time gap exceeds this value (archive runs). */
  maxGapMs: number | null;
  stepMinutes: number | null;
  sourceSegments: OnsetSourceSegment[];
}

export type OnsetModelMode = "both" | "lightgbm" | "xgboost";

export function visibleModels(mode: OnsetModelMode): readonly OnsetModelName[] {
  if (mode === "both") return ONSET_MODEL_NAMES;
  return mode === "lightgbm" ? ["lightgbm"] : ["xgboost"];
}

function emptyProbabilities(): Record<OnsetModelName, Record<OnsetHorizon, number | null>> {
  const out = {} as Record<OnsetModelName, Record<OnsetHorizon, number | null>>;
  for (const model of ONSET_MODEL_NAMES) {
    out[model] = {} as Record<OnsetHorizon, number | null>;
    for (const horizon of ONSET_HORIZONS) out[model][horizon] = null;
  }
  return out;
}

function stateFromArchiveStatus(status: OnsetArchiveStatusKind): OnsetSeriesPointState {
  return status;
}

function pointFromArchiveRecord(record: OnsetArchiveRecord): OnsetSeriesPoint {
  const probabilities = emptyProbabilities();
  if (record.s === "ok" && record.p) {
    for (let i = 0; i < ONSET_ARCHIVE_SERIES.length; i++) {
      const { model, horizon } = ONSET_ARCHIVE_SERIES[i];
      probabilities[model][horizon] = record.p[i] ?? null;
    }
  }
  const q = record.q;
  const hasQuality =
    q[0] !== null || q[1] !== null || q[2] !== null || q[3] !== null;
  return {
    t: Date.parse(record.t),
    state: stateFromArchiveStatus(record.s),
    probabilities,
    quality: hasQuality
      ? {
          rawCoverage120: q[0],
          imfValidFrac120: q[1],
          plasmaValidFrac120: q[2],
          tailGapMinutes: q[3],
        }
      : null,
    source: record.src,
    dataAgeMinutes: record.age,
  };
}

/** Build source segments over the time range actually covered by points with a source. */
export function buildSourceSegments(points: readonly OnsetSeriesPoint[]): OnsetSourceSegment[] {
  const segments: OnsetSourceSegment[] = [];
  let lastSource: string | null = null;
  for (const point of points) {
    if (!point.source) continue;
    if (segments.length === 0) {
      segments.push({ fromMs: point.t, toMs: point.t, source: point.source });
      lastSource = point.source;
      continue;
    }
    const current = segments[segments.length - 1];
    if (point.source === current.source || point.source === lastSource) {
      current.toMs = point.t;
    } else {
      segments.push({ fromMs: point.t, toMs: point.t, source: point.source });
    }
    lastSource = point.source;
  }
  return segments;
}

export function sourceSwitchCount(points: readonly OnsetSeriesPoint[]): number {
  let count = 0;
  let last: string | null = null;
  let seen = false;
  for (const point of points) {
    if (!point.source) continue;
    if (seen && last !== null && point.source !== last) count++;
    last = point.source;
    seen = true;
  }
  return count;
}

/** Convert the reconstructed history (optionally sliced to 6/12/24 h) into a chart view. */
export function chartViewFromHistory(
  history: OnsetHistoryResult,
  options: { hours?: number; source: string | null } = { source: null },
): OnsetChartView {
  const sliced =
    options.hours !== undefined && options.hours < history.hours
      ? sliceOnsetHistory(history, options.hours)
      : history;
  const points: OnsetSeriesPoint[] = [];
  for (let i = 0; i < sliced.times.length; i++) {
    const diag = sliced.diagnostics[i];
    const state: OnsetSeriesPointState = diag ? diag.state : "no_history";
    const probabilities = emptyProbabilities();
    for (const model of ONSET_MODEL_NAMES) {
      for (const horizon of ONSET_HORIZONS) {
        probabilities[model][horizon] = sliced.probabilities[model][horizon][i] ?? null;
      }
    }
    points.push({
      t: sliced.times[i],
      state,
      probabilities,
      quality: diag
        ? {
            rawCoverage120: diag.rawCoverage120,
            imfValidFrac120: diag.imfValidFrac120,
            plasmaValidFrac120: diag.plasmaValidFrac120,
            tailGapMinutes: diag.tailGapMinutes,
          }
        : null,
      source: options.source,
      dataAgeMinutes: null,
    });
  }
  return {
    mode: "reconstructed",
    fromMs: sliced.fromMs,
    toMs: sliced.toMs,
    points,
    validPoints: sliced.validPoints,
    totalPoints: sliced.totalPoints,
    maxGapMs: null,
    stepMinutes: sliced.stepMinutes,
    sourceSegments: buildSourceSegments(points),
  };
}

/** Build a chart window of the last `days` days from archived issued forecasts. */
export function chartViewFromArchive(
  archive: OnsetArchive,
  options: { days: OnsetArchiveDays; endMs: number },
): OnsetChartView {
  const windowMs = options.days * 86_400_000;
  const fromMs = options.endMs - windowMs;
  const toMs = options.endMs;
  const points: OnsetSeriesPoint[] = [];
  for (const record of archive.records) {
    const t = Date.parse(record.t);
    if (!Number.isFinite(t) || t < fromMs || t > toMs) continue;
    points.push(pointFromArchiveRecord(record));
  }
  const validPoints = points.filter(
    (p) => p.state === "ok" && p.probabilities.lightgbm[15] !== null,
  ).length;
  return {
    mode: "archive",
    fromMs,
    toMs,
    points,
    validPoints,
    totalPoints: points.length,
    maxGapMs: ONSET_ARCHIVE_MAX_GAP_MS,
    stepMinutes: null,
    sourceSegments: buildSourceSegments(points),
  };
}

function fmtPct(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return "–";
  const text = (v * 100).toFixed(1).replace(".", ",");
  return `${text} %`;
}

function fmtNum(v: number | null, digits = 0): string {
  if (v === null || !Number.isFinite(v)) return "–";
  return v.toFixed(digits).replace(".", ",");
}

/** German explanation for a point that has no probability. */
export function gapReasonText(point: OnsetSeriesPoint): string {
  if (point.state === "ok") return "";
  if (point.state === "no_history") {
    return "Keine 120-Minuten-Vorgeschichte in Erdzeit (Fenster noch nicht gefüllt).";
  }
  if (point.state === "stale") {
    return point.dataAgeMinutes !== null
      ? `SWPC-Daten veraltet: Datenalter ${point.dataAgeMinutes} min (Grenze ${ONSET_MAX_DATA_AGE_MINUTES} min).`
      : `SWPC-Daten veraltet (Grenze ${ONSET_MAX_DATA_AGE_MINUTES} min).`;
  }
  if (point.state === "data_error") return "Keine Live-Daten der aktiven SWPC-Quelle.";
  if (point.state === "model_error") return "Modell konnte nicht geladen werden.";
  const q = point.quality;
  const parts: string[] = [];
  if (point.state === "tail_gap" || (q?.tailGapMinutes ?? 0) > ONSET_MAX_DATA_AGE_MINUTES) {
    parts.push(
      `Randlücke ${fmtNum(q?.tailGapMinutes ?? null)} min (> ${ONSET_MAX_DATA_AGE_MINUTES} min)`,
    );
  }
  if (q) {
    if (q.rawCoverage120 === null || q.rawCoverage120 < ONSET_MIN_COVERAGE) {
      parts.push(`Rohabdeckung ${fmtPct(q.rawCoverage120)} (< 50 %)`);
    }
    if (q.imfValidFrac120 === null || q.imfValidFrac120 < ONSET_MIN_COVERAGE) {
      parts.push(`IMF gültig ${fmtPct(q.imfValidFrac120)} (< 50 %)`);
    }
    if (q.plasmaValidFrac120 === null || q.plasmaValidFrac120 < ONSET_MIN_COVERAGE) {
      parts.push(`Plasma gültig ${fmtPct(q.plasmaValidFrac120)} (< 50 %)`);
    }
  }
  return parts.length > 0
    ? `Eingaben unvollständig: ${parts.join(" · ")}.`
    : "Eingaben unvollständig.";
}

export interface OnsetGapSummary {
  noHistory: number;
  incomplete: number;
  tailGap: number;
  stale: number;
  other: number;
  total: number;
}

export function summarizeGaps(points: readonly OnsetSeriesPoint[]): OnsetGapSummary {
  const summary: OnsetGapSummary = {
    noHistory: 0,
    incomplete: 0,
    tailGap: 0,
    stale: 0,
    other: 0,
    total: 0,
  };
  for (const point of points) {
    if (point.state === "ok") continue;
    summary.total++;
    if (point.state === "no_history") summary.noHistory++;
    else if (point.state === "incomplete") summary.incomplete++;
    else if (point.state === "tail_gap") summary.tailGap++;
    else if (point.state === "stale") summary.stale++;
    else summary.other++;
  }
  return summary;
}

export interface OnsetSeriesHighlight {
  validPoints: number;
  totalPoints: number;
  max: {
    value: number;
    t: number;
    horizon: OnsetHorizon;
    model: OnsetModelName;
  } | null;
}

/** Highest visible probability in the view plus visible point counts. */
export function seriesHighlight(
  view: OnsetChartView,
  horizons: readonly OnsetHorizon[],
  modelMode: OnsetModelMode,
): OnsetSeriesHighlight {
  const models = visibleModels(modelMode);
  const activeHorizons = new Set(horizons);
  let validPoints = 0;
  let max: OnsetSeriesHighlight["max"] = null;
  for (const point of view.points) {
    let any = false;
    for (const model of models) {
      for (const horizon of ONSET_HORIZONS) {
        if (!activeHorizons.has(horizon)) continue;
        const value = point.probabilities[model][horizon];
        if (value === null || !Number.isFinite(value)) continue;
        any = true;
        if (
          max === null ||
          value > max.value ||
          (value === max.value && point.t < max.t)
        ) {
          max = { value, t: point.t, horizon, model };
        }
      }
    }
    if (any) validPoints++;
  }
  return { validPoints, totalPoints: view.points.length, max };
}

export interface OnsetDailySummaryRow {
  dateKey: string;
  label: string;
  records: number;
  valid: number;
  gaps: number;
  max: {
    value: number;
    t: number;
    horizon: OnsetHorizon;
  } | null;
}

/** Per-UTC-day summary of an archive chart view (for the accessible multi-day table). */
export function dailyArchiveSummary(
  view: OnsetChartView,
  horizons: readonly OnsetHorizon[],
  modelMode: OnsetModelMode,
): OnsetDailySummaryRow[] {
  if (view.mode !== "archive") return [];
  const models = visibleModels(modelMode);
  const activeHorizons = new Set(horizons);
  const rows = new Map<string, OnsetDailySummaryRow>();
  for (const point of view.points) {
    const date = new Date(point.t);
    const dateKey = date.toISOString().slice(0, 10);
    const label = `${String(date.getUTCDate()).padStart(2, "0")}.${String(
      date.getUTCMonth() + 1,
    ).padStart(2, "0")}.${date.getUTCFullYear()}`;
    let row = rows.get(dateKey);
    if (!row) {
      row = { dateKey, label, records: 0, valid: 0, gaps: 0, max: null };
      rows.set(dateKey, row);
    }
    row.records++;
    if (point.state !== "ok") {
      row.gaps++;
      continue;
    }
    let any = false;
    for (const model of models) {
      for (const horizon of ONSET_HORIZONS) {
        if (!activeHorizons.has(horizon)) continue;
        const value = point.probabilities[model][horizon];
        if (value === null || !Number.isFinite(value)) continue;
        any = true;
        if (
          row.max === null ||
          value > row.max.value ||
          (value === row.max.value && point.t < row.max.t)
        ) {
          row.max = { value, t: point.t, horizon };
        }
      }
    }
    if (any) row.valid++;
  }
  return Array.from(rows.values()).sort((a, b) => a.dateKey.localeCompare(b.dateKey));
}
