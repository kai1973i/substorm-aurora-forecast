/**
 * Retrospective verification of archived Onset forecasts against AL onsets.
 *
 * Labels follow Newell & Gjerloev (2011) on OMNI 1-minute AL (same criteria as the
 * training labels, but computed here from the public NASA OMNI data, not from SuperMAG).
 * OMNI is delayed and is not a real-time service, so this file usually lags the archive.
 * A GitHub Actions job evaluates the archive once per day; the web app only reads the
 * compact result file. Pure evaluation helpers live here for tests and the script.
 */
import {
  ONSET_HORIZONS,
  ONSET_MODEL_NAMES,
  type OnsetHorizon,
  type OnsetModelName,
} from "./substorm-onset-features.ts";
import type { OnsetArchiveRecord } from "./substorm-onset-archive.ts";

export const ONSET_VERIFICATION_SCHEMA = "onset-live-verification/1";
export const ONSET_VERIFICATION_MIN_SAMPLES = 24;
export const ONSET_VERIFICATION_ROLLING_DAYS = [7, 30] as const;
export const ONSET_VERIFICATION_HORIZON_EXTRAS_MINUTES = 30;
export const ONSET_VERIFICATION_MAX_AL_GAP_MINUTES = 10;

export type OnsetVerificationStatus =
  | "ok"
  | "no_archive"
  | "no_omni_coverage"
  | "too_few_samples"
  | "omni_unavailable";

export interface OnsetVerificationBin {
  lower: number;
  upper: number;
  count: number;
  meanPredicted: number;
  observedRate: number;
}

export interface OnsetVerificationMetrics {
  n: number;
  positives: number;
  baseRate: number | null;
  brier: number | null;
  meanPredicted: number | null;
  ece: number | null;
  bins: OnsetVerificationBin[];
  threshold: number;
  alerts: number;
  alertRate: number | null;
  hitRate: number | null;
  precision: number | null;
  falseAlarmRateAmongNegatives: number | null;
}

export interface OnsetVerificationWindow {
  from: string | null;
  to: string | null;
  models: Record<OnsetModelName, Record<OnsetHorizon, OnsetVerificationMetrics>>;
}

export type OnsetVerificationWindowName = "7d" | "30d" | "all";

export interface OnsetVerification {
  schema: string;
  generatedAt: string;
  status: OnsetVerificationStatus;
  description: string;
  archive: {
    records: number;
    okRecords: number;
    firstIssue: string | null;
    lastIssue: string | null;
  };
  omni: {
    years: number[];
    firstAl: string | null;
    lastAl: string | null;
  };
  counts: {
    evaluatedByHorizon: Record<OnsetHorizon, number>;
    skippedCoverage: number;
    skippedInvalid: number;
    observedOnsets: number;
  };
  observedOnsets: string[];
  windows: Record<OnsetVerificationWindowName, OnsetVerificationWindow>;
  error: string | null;
}

export interface OnsetVerificationThresholds {
  lightgbm: Record<OnsetHorizon, number>;
  xgboost: Record<OnsetHorizon, number>;
}

interface AlSample {
  t: number;
  y: number;
  /** Six probabilities in ONSET_ARCHIVE_SERIES order. */
  p: (number | null)[];
}

function round(value: number | null, digits = 4): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

/** Newell & Gjerloev (2011) onset criteria on 1-minute AL (same as live evaluation). */
export function findAlOnsets(timesMs: readonly number[], al: readonly number[]): number[] {
  const onsets: number[] = [];
  let last = -Infinity;
  const n = Math.min(timesMs.length, al.length);
  for (let i = 0; i + 30 < n; i++) {
    const a0 = al[i];
    if (!Number.isFinite(a0)) continue;
    if (
      Number.isFinite(al[i + 1]) &&
      Number.isFinite(al[i + 2]) &&
      Number.isFinite(al[i + 3]) &&
      al[i + 1] - a0 < -15 &&
      al[i + 2] - a0 < -30 &&
      al[i + 3] - a0 < -45
    ) {
      let sum = 0;
      let ok = true;
      for (let j = i + 4; j <= i + 29; j++) {
        if (!Number.isFinite(al[j])) {
          ok = false;
          break;
        }
        sum += al[j];
      }
      if (ok && sum / 26 - a0 < -100) {
        const t = timesMs[i];
        if (t - last >= 30 * 60_000) {
          onsets.push(t);
          last = t;
        }
      }
    }
  }
  return onsets;
}

/** True if 1-minute AL timestamps cover [startMs, endMs] with no gap above maxGap. */
export function alCoverageComplete(
  alTimes: readonly number[],
  startMs: number,
  endMs: number,
  maxGapMs = ONSET_VERIFICATION_MAX_AL_GAP_MINUTES * 60_000,
): boolean {
  if (alTimes.length === 0) return false;
  let lo = 0;
  let hi = alTimes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (alTimes[mid] < startMs) lo = mid + 1;
    else hi = mid;
  }
  if (lo >= alTimes.length) return false;
  let prev = alTimes[lo];
  if (prev - startMs > maxGapMs) return false;
  for (let i = lo + 1; i < alTimes.length && alTimes[i] <= endMs; i++) {
    if (alTimes[i] - prev > maxGapMs) return false;
    prev = alTimes[i];
  }
  return prev >= endMs - Math.min(maxGapMs, 5 * 60_000);
}

function firstOnsetInRange(onsets: readonly number[], startMs: number, endMs: number): boolean {
  let lo = 0;
  let hi = onsets.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (onsets[mid] < startMs) lo = mid + 1;
    else hi = mid;
  }
  return lo < onsets.length && onsets[lo] < endMs;
}

function metricsFor(
  samples: readonly AlSample[],
  valueIndex: number,
  threshold: number,
): OnsetVerificationMetrics {
  const values: Array<{ p: number; y: number }> = [];
  for (const s of samples) {
    const p = s.p[valueIndex];
    if (p !== null && Number.isFinite(p)) values.push({ p, y: s.y });
  }
  const n = values.length;
  let positives = 0;
  let brierSum = 0;
  let predSum = 0;
  let alerts = 0;
  let hits = 0;
  const bins = Array.from({ length: 10 }, (_, i) => ({
    lower: i / 10,
    upper: (i + 1) / 10,
    count: 0,
    sumPred: 0,
    sumY: 0,
  }));
  for (const { p, y } of values) {
    positives += y;
    brierSum += (p - y) ** 2;
    predSum += p;
    if (p >= threshold) {
      alerts++;
      if (y === 1) hits++;
    }
    const binIndex = Math.min(9, Math.max(0, Math.floor(p * 10)));
    const bin = bins[binIndex];
    bin.count++;
    bin.sumPred += p;
    bin.sumY += y;
  }
  let ece = 0;
  const binOut: OnsetVerificationBin[] = [];
  for (const bin of bins) {
    if (bin.count === 0) continue;
    const meanPredicted = bin.sumPred / bin.count;
    const observedRate = bin.sumY / bin.count;
    binOut.push({
      lower: bin.lower,
      upper: bin.upper,
      count: bin.count,
      meanPredicted: round(meanPredicted, 4) as number,
      observedRate: round(observedRate, 4) as number,
    });
    ece += (bin.count / n) * Math.abs(meanPredicted - observedRate);
  }
  const negatives = n - positives;
  return {
    n,
    positives,
    baseRate: n > 0 ? round(positives / n, 4) : null,
    brier: n > 0 ? round(brierSum / n, 5) : null,
    meanPredicted: n > 0 ? round(predSum / n, 4) : null,
    ece: n > 0 ? round(ece, 4) : null,
    bins: binOut,
    threshold: round(threshold, 6) as number,
    alerts,
    alertRate: n > 0 ? round(alerts / n, 4) : null,
    hitRate: positives > 0 ? round(hits / positives, 4) : null,
    precision: alerts > 0 ? round(hits / alerts, 4) : null,
    falseAlarmRateAmongNegatives:
      negatives > 0 ? round((alerts - hits) / negatives, 4) : null,
  };
}

function emptyWindow(): OnsetVerificationWindow {
  const models = {} as OnsetVerificationWindow["models"];
  for (const model of ONSET_MODEL_NAMES) {
    models[model] = {} as Record<OnsetHorizon, OnsetVerificationMetrics>;
    for (const horizon of ONSET_HORIZONS) {
      models[model][horizon] = metricsFor([], 0, 1);
    }
  }
  return { from: null, to: null, models };
}

export function emptyOnsetVerification(
  options: {
    generatedAt: string;
    status: OnsetVerificationStatus;
    description: string;
    error?: string | null;
  },
): OnsetVerification {
  return {
    schema: ONSET_VERIFICATION_SCHEMA,
    generatedAt: options.generatedAt,
    status: options.status,
    description: options.description,
    archive: { records: 0, okRecords: 0, firstIssue: null, lastIssue: null },
    omni: { years: [], firstAl: null, lastAl: null },
    counts: {
      evaluatedByHorizon: { 15: 0, 30: 0, 60: 0 },
      skippedCoverage: 0,
      skippedInvalid: 0,
      observedOnsets: 0,
    },
    observedOnsets: [],
    windows: { "7d": emptyWindow(), "30d": emptyWindow(), all: emptyWindow() },
    error: options.error ?? null,
  };
}

export interface EvaluateOnsetArchiveOptions {
  records: readonly OnsetArchiveRecord[];
  /** Sorted or unsorted 1-minute AL timestamps (UTC ms). */
  alTimesMs: readonly number[];
  /** Newell & Gjerloev onsets detected on that AL series (UTC ms). */
  onsetsMs: readonly number[];
  thresholds: OnsetVerificationThresholds;
  generatedAt: string;
  minimumSamples?: number;
  alYears?: readonly number[];
}

/**
 * Evaluate archived forecasts against already detected AL onsets. For each horizon H an
 * archived record at Earth issue time t is evaluable if AL data covers
 * [t, t + H + 30 min] (30 min tail for onset detection). The label is 1 if an AL onset
 * lies in [t, t + H), matching the training label window.
 */
export function evaluateOnsetArchive(
  options: EvaluateOnsetArchiveOptions,
): OnsetVerification {
  const records = [...options.records].sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
  const alTimes = [...options.alTimesMs].sort((a, b) => a - b);
  const onsets = [...options.onsetsMs].sort((a, b) => a - b);
  const minimumSamples = options.minimumSamples ?? ONSET_VERIFICATION_MIN_SAMPLES;
  const okRecords = records.filter(
    (r) => r.s === "ok" && Array.isArray(r.p) && r.p.some((v) => v !== null),
  );
  const base = emptyOnsetVerification({
    generatedAt: options.generatedAt,
    status: "no_archive",
    description:
      "Operative Prüfung der archivierten Onset-Wahrscheinlichkeiten gegen AL-Onsets (OMNI 1-min, Newell & Gjerloev 2011).",
  });
  base.archive = {
    records: records.length,
    okRecords: okRecords.length,
    firstIssue: okRecords.length > 0 ? okRecords[0].t : null,
    lastIssue: okRecords.length > 0 ? okRecords[okRecords.length - 1].t : null,
  };
  base.omni = {
    years: Array.from(
      new Set(
        options.alYears ??
          alTimes.map((t) => new Date(t).getUTCFullYear()),
      ),
    ).sort((a, b) => a - b),
    firstAl: alTimes.length > 0 ? new Date(alTimes[0]).toISOString() : null,
    lastAl: alTimes.length > 0 ? new Date(alTimes[alTimes.length - 1]).toISOString() : null,
  };
  if (okRecords.length === 0) return base;

  let skippedInvalid = 0;
  let skippedCoverage = 0;
  const samplesByHorizon = {} as Record<OnsetHorizon, AlSample[]>;
  for (const horizon of ONSET_HORIZONS) {
    const list: AlSample[] = [];
    for (const record of okRecords) {
      const t = Date.parse(record.t);
      if (!Number.isFinite(t) || !record.p) {
        skippedInvalid++;
        continue;
      }
      const horizonMs = horizon * 60_000;
      const detectionEnd = t + horizonMs + ONSET_VERIFICATION_HORIZON_EXTRAS_MINUTES * 60_000;
      if (!alCoverageComplete(alTimes, t, detectionEnd)) {
        skippedCoverage++;
        continue;
      }
      const y = firstOnsetInRange(onsets, t, t + horizonMs) ? 1 : 0;
      list.push({ t, y, p: record.p });
    }
    samplesByHorizon[horizon] = list;
  }

  const minHorizonN = Math.min(
    ...ONSET_HORIZONS.map((h) => samplesByHorizon[h].length),
  );
  const totalEvaluated = ONSET_HORIZONS.reduce((sum, h) => sum + samplesByHorizon[h].length, 0);
  const status: OnsetVerificationStatus =
    totalEvaluated === 0
      ? "no_omni_coverage"
      : minHorizonN < minimumSamples
        ? "too_few_samples"
        : "ok";
  base.status = status;
  base.counts = {
    evaluatedByHorizon: {
      15: samplesByHorizon[15].length,
      30: samplesByHorizon[30].length,
      60: samplesByHorizon[60].length,
    },
    skippedCoverage,
    skippedInvalid,
    observedOnsets: 0,
  };

  // Observed onsets for chart markers: archive span, extended by the longest horizon.
  const firstArchive = Date.parse(okRecords[0].t);
  const lastArchive = Date.parse(okRecords[okRecords.length - 1].t);
  const markerFrom = firstArchive - 60 * 60_000;
  const markerTo = lastArchive + 60 * 60_000;
  const markers = onsets.filter((t) => t >= markerFrom && t <= markerTo);
  base.observedOnsets = markers.map((t) => new Date(t).toISOString());
  base.counts.observedOnsets = markers.length;

  let maxT: number | null = null;
  for (const horizon of ONSET_HORIZONS) {
    for (const sample of samplesByHorizon[horizon]) {
      if (maxT === null || sample.t > maxT) maxT = sample.t;
    }
  }

  function buildWindow(
    windowName: OnsetVerificationWindowName,
  ): OnsetVerificationWindow {
    const days = windowName === "7d" ? 7 : windowName === "30d" ? 30 : null;
    const cutoff = days !== null && maxT !== null ? maxT - days * 86_400_000 : null;
    const window = emptyWindow();
    let fromMs: number | null = null;
    let toMs: number | null = null;
    for (const horizon of ONSET_HORIZONS) {
      const samples = samplesByHorizon[horizon].filter((s) => cutoff === null || s.t >= cutoff);
      for (const sample of samples) {
        if (fromMs === null || sample.t < fromMs) fromMs = sample.t;
        if (toMs === null || sample.t > toMs) toMs = sample.t;
      }
      for (const model of ONSET_MODEL_NAMES) {
        for (let k = 0; k < ONSET_HORIZONS.length; k++) {
          // Value index in ONSET_ARCHIVE_SERIES: lightgbm 15/30/60 -> 0/1/2, xgboost -> 3/4/5
          const valueIndex =
            (model === "lightgbm" ? 0 : 3) + ONSET_HORIZONS.indexOf(horizon);
          window.models[model][horizon] = metricsFor(
            samples,
            valueIndex,
            options.thresholds[model][horizon],
          );
        }
      }
    }
    window.from = fromMs !== null ? new Date(fromMs).toISOString() : null;
    window.to = toMs !== null ? new Date(toMs).toISOString() : null;
    return window;
  }

  base.windows = {
    "7d": buildWindow("7d"),
    "30d": buildWindow("30d"),
    all: buildWindow("all"),
  };
  return base;
}

/** Parse a verification file; returns null for invalid or missing data. */
export function parseOnsetVerification(input: unknown): OnsetVerification | null {
  if (typeof input !== "object" || input === null) return null;
  const raw = input as Partial<OnsetVerification>;
  if (raw.schema !== ONSET_VERIFICATION_SCHEMA) return null;
  if (typeof raw.generatedAt !== "string") return null;
  if (
    raw.status !== "ok" &&
    raw.status !== "no_archive" &&
    raw.status !== "no_omni_coverage" &&
    raw.status !== "too_few_samples" &&
    raw.status !== "omni_unavailable"
  ) {
    return null;
  }
  if (!Array.isArray(raw.observedOnsets) || typeof raw.windows !== "object" || !raw.windows) {
    return null;
  }
  for (const name of ["7d", "30d", "all"] as const) {
    const window = (raw.windows as Record<string, unknown>)[name];
    if (typeof window !== "object" || window === null) return null;
  }
  return raw as OnsetVerification;
}

/** Fetch the static verification JSON; returns null on any error. */
export async function fetchOnsetVerification(
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ verification: OnsetVerification | null; error: string | null }> {
  try {
    const response = await fetchImpl(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) {
      return { verification: null, error: `Prüfdatei nicht erreichbar (HTTP ${response.status}).` };
    }
    const parsed = parseOnsetVerification(await response.json());
    if (!parsed) return { verification: null, error: "Prüfdatei hat ein unbekanntes Format." };
    return { verification: parsed, error: null };
  } catch (error) {
    return {
      verification: null,
      error: error instanceof Error ? error.message : "Prüfdatei nicht erreichbar.",
    };
  }
}

export function onsetVerificationMetrics(
  verification: OnsetVerification,
  windowName: OnsetVerificationWindowName,
  model: OnsetModelName,
  horizon: OnsetHorizon,
): OnsetVerificationMetrics {
  return verification.windows[windowName].models[model][horizon];
}
