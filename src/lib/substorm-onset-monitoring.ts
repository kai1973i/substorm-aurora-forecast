/**
 * Reliability and drift monitoring for the Onset archive.
 *
 * Combines: archive coverage/status counts/source switches, comparison of archived issue
 * values with the retrospective 24 h reconstruction (revision check), whether current raw
 * model margins lie inside the frozen calibration range, physical sanity of the compact
 * input context and the activity terciles from the model manifest. It does not claim a
 * full training-input drift test: the web app has no per-feature training quantiles.
 * Verification against delayed OMNI AL onsets is reported separately from
 * `substorm-onset-verification.ts`.
 */
import {
  ONSET_HORIZONS,
  type OnsetHorizon,
  type OnsetInputContext,
  type OnsetModelName,
} from "./substorm-onset-features.ts";
import type { OnsetModelSet, OnsetModelPredictions } from "./substorm-onset-models.ts";
import type { OnsetHistoryResult } from "./substorm-onset-history.ts";
import type { SubstormOnsetStatus } from "./substorm-onset.ts";
import {
  ONSET_ARCHIVE_SERIES,
  type OnsetArchive,
  type OnsetArchiveStatusKind,
} from "./substorm-onset-archive.ts";
import type { OnsetVerification } from "./substorm-onset-verification.ts";

export interface OnsetArchiveCoverage {
  windowDays: number;
  records: number;
  okRecords: number;
  /** Expected 15-minute slots in the window (approximate because cron runs jitter). */
  expectedSlots: number;
  missingSlots: number;
  statusCounts: Partial<Record<OnsetArchiveStatusKind, number>>;
  sources: string[];
  sourceSwitches: number;
  meanDataAgeMinutes: number | null;
  minRawCoverage: number | null;
  firstMs: number | null;
  lastMs: number | null;
  lastRecordAgeMinutes: number | null;
}

export interface OnsetRevisionStats {
  matchedRecords: number;
  valuesCompared: number;
  meanAbsDiffPp: number | null;
  maxAbsDiffPp: number | null;
}

export interface OnsetCalibrationCheck {
  model: OnsetModelName;
  horizon: OnsetHorizon;
  raw: number;
  probability: number;
  scoreMin: number;
  scoreMax: number;
  probabilityMin: number;
  probabilityMax: number;
  outOfRange: boolean;
}

export type OnsetActivityLevel = "ruhig" | "mittel" | "aktiv";

export interface OnsetMonitoring {
  archiveAvailable: boolean;
  archiveUnavailable: boolean;
  archiveError: string | null;
  archiveUpdatedAtMs: number | null;
  archiveRetainedDays: number | null;
  coverage24h: OnsetArchiveCoverage;
  coverage7d: OnsetArchiveCoverage;
  coverage30d: OnsetArchiveCoverage;
  revision: OnsetRevisionStats;
  calibrationChecks: OnsetCalibrationCheck[];
  calibrationOutOfRange: number;
  inputs: OnsetInputContext | null;
  inputFlags: string[];
  activityLevel: OnsetActivityLevel | null;
  activityQuantiles: [number, number] | null;
  archiveMean24h: Record<OnsetHorizon, number | null>;
  verificationStatus: string | null;
}

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

function emptyCoverage(windowDays: number): OnsetArchiveCoverage {
  return {
    windowDays,
    records: 0,
    okRecords: 0,
    expectedSlots: Math.round((windowDays * 24 * 60) / 15),
    missingSlots: Math.round((windowDays * 24 * 60) / 15),
    statusCounts: {},
    sources: [],
    sourceSwitches: 0,
    meanDataAgeMinutes: null,
    minRawCoverage: null,
    firstMs: null,
    lastMs: null,
    lastRecordAgeMinutes: null,
  };
}

/** Coverage and status summary for one window ending at `nowMs`. */
export function archiveCoverage(
  archive: OnsetArchive | null,
  windowDays: number,
  nowMs: number,
): OnsetArchiveCoverage {
  const base = emptyCoverage(windowDays);
  if (!archive) return base;
  const fromMs = nowMs - windowDays * DAY_MS;
  const inWindow = archive.records.filter((r) => {
    const t = Date.parse(r.t);
    return Number.isFinite(t) && t >= fromMs && t <= nowMs;
  });
  if (inWindow.length === 0) return base;
  const statusCounts: Partial<Record<OnsetArchiveStatusKind, number>> = {};
  let okRecords = 0;
  let ageSum = 0;
  let ageCount = 0;
  let minRawCoverage: number | null = null;
  let firstMs: number | null = null;
  let lastMs: number | null = null;
  const sources = new Set<string>();
  for (const record of inWindow) {
    statusCounts[record.s] = (statusCounts[record.s] ?? 0) + 1;
    if (record.s === "ok" && record.p && record.p.some((v) => v !== null)) okRecords++;
    const t = Date.parse(record.t);
    if (firstMs === null || t < firstMs) firstMs = t;
    if (lastMs === null || t > lastMs) lastMs = t;
    if (record.src) sources.add(record.src);
    if (typeof record.age === "number" && Number.isFinite(record.age)) {
      ageSum += record.age;
      ageCount++;
    }
    const cov = record.q[0];
    if (typeof cov === "number" && Number.isFinite(cov)) {
      minRawCoverage = minRawCoverage === null ? cov : Math.min(minRawCoverage, cov);
    }
  }
  let switches = 0;
  let lastSource: string | null = null;
  const sorted = [...inWindow].sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
  for (const record of sorted) {
    if (!record.src) continue;
    if (lastSource !== null && record.src !== lastSource) switches++;
    lastSource = record.src;
  }
  const expectedSlots = Math.round((windowDays * 24 * 60) / 15);
  return {
    windowDays,
    records: inWindow.length,
    okRecords,
    expectedSlots,
    missingSlots: Math.max(0, expectedSlots - inWindow.length),
    statusCounts,
    sources: Array.from(sources).sort(),
    sourceSwitches: switches,
    meanDataAgeMinutes: ageCount > 0 ? ageSum / ageCount : null,
    minRawCoverage,
    firstMs,
    lastMs,
    lastRecordAgeMinutes:
      lastMs !== null ? Math.max(0, Math.round((nowMs - lastMs) / MINUTE_MS)) : null,
  };
}

/**
 * Compare archived issued probabilities with the retrospective reconstruction at nearby
 * issue times (within ±8 min, half the 15-minute grid). Only overlapping values count.
 */
export function onsetRevisionStats(
  archive: OnsetArchive | null,
  reconstructed: OnsetHistoryResult | null,
  maxOffsetMs = 8 * MINUTE_MS,
): OnsetRevisionStats {
  if (!archive || !reconstructed || reconstructed.times.length === 0) {
    return { matchedRecords: 0, valuesCompared: 0, meanAbsDiffPp: null, maxAbsDiffPp: null };
  }
  const times = reconstructed.times;
  let matchedRecords = 0;
  let valuesCompared = 0;
  let sumAbs = 0;
  let maxAbs = 0;
  for (const record of archive.records) {
    if (record.s !== "ok" || !record.p) continue;
    const t = Date.parse(record.t);
    if (!Number.isFinite(t) || t < times[0] - maxOffsetMs || t > times[times.length - 1] + maxOffsetMs) {
      continue;
    }
    // Nearest grid time.
    let lo = 0;
    let hi = times.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (times[mid] <= t) lo = mid;
      else hi = mid;
    }
    const candidateA = lo;
    const candidateB = Math.abs(times[hi] - t) < Math.abs(times[lo] - t) ? hi : lo;
    if (Math.abs(times[candidateB] - t) > maxOffsetMs) continue;
    let comparedHere = false;
    for (let k = 0; k < ONSET_ARCHIVE_SERIES.length; k++) {
      const { model, horizon } = ONSET_ARCHIVE_SERIES[k];
      const archivedValue = record.p[k];
      const reconstructedValue = reconstructed.probabilities[model][horizon][candidateB];
      if (
        archivedValue === null ||
        reconstructedValue === null ||
        !Number.isFinite(archivedValue) ||
        !Number.isFinite(reconstructedValue)
      ) {
        continue;
      }
      const diffPp = Math.abs(archivedValue - reconstructedValue) * 100;
      if (!Number.isFinite(diffPp)) continue;
      valuesCompared++;
      comparedHere = true;
      sumAbs += diffPp;
      if (diffPp > maxAbs) maxAbs = diffPp;
    }
    if (comparedHere) matchedRecords++;
  }
  return {
    matchedRecords,
    valuesCompared,
    meanAbsDiffPp: valuesCompared > 0 ? sumAbs / valuesCompared : null,
    maxAbsDiffPp: valuesCompared > 0 ? maxAbs : null,
  };
}

/** Check each current raw margin against the frozen calibrator knot range. */
export function onsetCalibrationChecks(
  probabilities: OnsetModelPredictions | null,
  models: OnsetModelSet | null,
): OnsetCalibrationCheck[] {
  if (!probabilities || !models) return [];
  const checks: OnsetCalibrationCheck[] = [];
  for (const model of ["lightgbm", "xgboost"] as const) {
    for (const horizon of ONSET_HORIZONS) {
      const entry = models.manifest.models[model].horizons[String(horizon)];
      const calibrator = entry.calibration.calibrator;
      const scores = calibrator.scores;
      const fitted = calibrator.fitted;
      if (!Array.isArray(scores) || scores.length === 0 || !Array.isArray(fitted) || fitted.length === 0) {
        continue;
      }
      const cell = probabilities[model][horizon];
      const scoreMin = scores[0];
      const scoreMax = scores[scores.length - 1];
      const epsilon = 1e-9;
      const outOfRange =
        cell.raw < scoreMin - epsilon || cell.raw > scoreMax + epsilon;
      checks.push({
        model,
        horizon,
        raw: cell.raw,
        probability: cell.probability,
        scoreMin,
        scoreMax,
        probabilityMin: fitted[0],
        probabilityMax: fitted[fitted.length - 1],
        outOfRange,
      });
    }
  }
  return checks;
}

function inputSanityFlags(inputs: OnsetInputContext | null): string[] {
  if (!inputs) return [];
  const flags: string[] = [];
  const speed = inputs.vxLast !== null ? Math.abs(inputs.vxLast) : null;
  if (speed !== null && (speed < 150 || speed > 900)) {
    flags.push(`Geschwindigkeit |vx| = ${speed.toFixed(0)} km/s außerhalb 150–900 km/s`);
  }
  if (inputs.densityLast !== null && (inputs.densityLast <= 0 || inputs.densityLast > 100)) {
    flags.push(`Dichte ${inputs.densityLast.toFixed(1)} cm⁻³ ungewöhnlich`);
  }
  if (inputs.bzLast !== null && Math.abs(inputs.bzLast) > 100) {
    flags.push(`|Bz| ${Math.abs(inputs.bzLast).toFixed(0)} nT ungewöhnlich hoch`);
  }
  if (inputs.btLast !== null && inputs.btLast < 0) {
    flags.push("Bt negativ (physikalisch ungewöhnlich)");
  }
  return flags;
}

export function activityLevelFor(
  newell60: number | null,
  quantiles: [number, number] | null,
): OnsetActivityLevel | null {
  if (newell60 === null || !Number.isFinite(newell60) || !quantiles) return null;
  if (newell60 < quantiles[0]) return "ruhig";
  if (newell60 < quantiles[1]) return "mittel";
  return "aktiv";
}

function archiveMeanForHorizon(
  archive: OnsetArchive | null,
  horizon: OnsetHorizon,
  nowMs: number,
): number | null {
  if (!archive) return null;
  const fromMs = nowMs - DAY_MS;
  const indexL = ONSET_HORIZONS.indexOf(horizon);
  const indexX = indexL + 3;
  let sum = 0;
  let count = 0;
  for (const record of archive.records) {
    if (record.s !== "ok" || !record.p) continue;
    const t = Date.parse(record.t);
    if (!Number.isFinite(t) || t < fromMs || t > nowMs) continue;
    for (const idx of [indexL, indexX]) {
      const value = record.p[idx];
      if (typeof value === "number" && Number.isFinite(value)) {
        sum += value;
        count++;
      }
    }
  }
  return count > 0 ? sum / count : null;
}

export interface BuildOnsetMonitoringOptions {
  archive: OnsetArchive | null;
  archiveError?: string | null;
  archiveUnavailable?: boolean;
  reconstructed: OnsetHistoryResult | null;
  status: SubstormOnsetStatus | null;
  models: OnsetModelSet | null;
  verification: OnsetVerification | null;
  nowMs: number;
}

/** Build the complete reliability/drift summary for the monitoring details. */
export function buildOnsetMonitoring(options: BuildOnsetMonitoringOptions): OnsetMonitoring {
  const { archive, status, models, verification, nowMs } = options;
  const rawActivity = models?.manifest.activity_quantiles;
  const activityQuantiles: [number, number] | null =
    Array.isArray(rawActivity) &&
    rawActivity.length >= 2 &&
    typeof rawActivity[0] === "number" &&
    typeof rawActivity[1] === "number" &&
    Number.isFinite(rawActivity[0]) &&
    Number.isFinite(rawActivity[1])
      ? [rawActivity[0], rawActivity[1]]
      : null;
  const inputs = status?.inputsContext ?? null;
  const checks = onsetCalibrationChecks(status?.probabilities ?? null, models);
  const archiveMean24h = {} as Record<OnsetHorizon, number | null>;
  for (const horizon of ONSET_HORIZONS) {
    archiveMean24h[horizon] = archiveMeanForHorizon(archive, horizon, nowMs);
  }
  return {
    archiveAvailable: archive !== null,
    archiveUnavailable: Boolean(options.archiveUnavailable),
    archiveError: options.archiveError ?? null,
    archiveUpdatedAtMs:
      archive?.updatedAt && Number.isFinite(Date.parse(archive.updatedAt))
        ? Date.parse(archive.updatedAt)
        : null,
    archiveRetainedDays: archive?.retainedDays ?? null,
    coverage24h: archiveCoverage(archive, 1, nowMs),
    coverage7d: archiveCoverage(archive, 7, nowMs),
    coverage30d: archiveCoverage(archive, 30, nowMs),
    revision: onsetRevisionStats(archive, options.reconstructed),
    calibrationChecks: checks,
    calibrationOutOfRange: checks.filter((c) => c.outOfRange).length,
    inputs,
    inputFlags: inputSanityFlags(inputs),
    activityLevel: activityLevelFor(inputs?.newell60 ?? null, activityQuantiles),
    activityQuantiles,
    archiveMean24h,
    verificationStatus: verification?.status ?? null,
  };
}
